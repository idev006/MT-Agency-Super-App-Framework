// VC-ADR-070: the print-shop profiles + sticker sizes are a system-admin setting (vc_settings sticker_print), audited,
// strict ranges; a size an active person type uses cannot be removed; person types accept any whole size in SIZE_RANGE.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {STICKER_PRINT_DEFAULTS, STICKER_PRINT_KEY, parseStickerPrint, readStickerPrint} from '../src/lib/domain/policies/StickerPrintPolicy.js';
import {DEFAULT_STICKER_CATEGORIES, parseStickerCategories} from '../src/lib/domain/policies/StickerCategoryPolicy.js';

const shopB = {id: 'shop-b-a3', name: 'ร้าน B แผ่น A3', rollWidthMm: 330, maxLengthMm: 480, gapMm: 2, bleedMm: 1.5, corner: 'SQUARE',
  cornerRadiusMm: 0, cutLine: 'SPOT', spotName: 'CutContour', lineStyle: 'DASHED', lineWidthPt: 0.5, registrationMarks: true, pricePerSqm: 180};
const next = {sizes: [10, 5, 8], profiles: [STICKER_PRINT_DEFAULTS.profiles[0], shopB], defaultProfileId: 'shop-b-a3'};
const stored = h => { const r = h.read('vc_settings').find(x => x.key === STICKER_PRINT_KEY); return r ? JSON.parse(r.value) : null; };

test('SP-01 defaults before anything is stored: sizes 5/8/10, one 120 cm roll profile, plain magenta solid line', async () => {
  const h = createAcceptanceHarness();
  const got = assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[STICKER_PRINT_KEY];
  assert.deepEqual(got, STICKER_PRINT_DEFAULTS);
  assert.deepEqual(got.sizes, [5, 8, 10]);
  assert.equal(got.profiles[0].rollWidthMm, 1200);
  assert.equal(got.profiles[0].cutLine, 'MAGENTA');
  assert.equal(got.profiles[0].lineStyle, 'SOLID');
  assert.equal(readStickerPrint({value: '{broken'}), STICKER_PRINT_DEFAULTS, 'an unreadable row reads as the defaults');
});

test('SP-02 a system admin saves profiles + sizes; stored sorted; audited before -> after; a non-admin is refused', async () => {
  const h = createAcceptanceHarness();
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: next}}), 'save')[STICKER_PRINT_KEY];
  assert.deepEqual(saved.sizes, [5, 8, 10]);
  assert.equal(saved.defaultProfileId, 'shop-b-a3');
  assert.deepEqual(stored(h).profiles[1], shopB);
  const audit = h.read('vc_change_audit').find(r => r.action === 'STICKER_PRINT_UPDATED');
  assert.match(audit.redacted_summary, /default=roll-120.*-> .*default=shop-b-a3/);
  assert.match(audit.redacted_summary, /shop-b-a3:330x480,gap=2,bleed=1.5,square,spot=CutContour,dashed 0.5pt,marks/);
  assertError(assert, await h.as('reg', 'system.config.update', {values: {[STICKER_PRINT_KEY]: next}}), 'FORBIDDEN', 'not an admin');
});

test('SP-03 out-of-range or wrong-shape values are refused and the stored value stays', async () => {
  const h = createAcceptanceHarness();
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: next}}), 'save');
  const p = shopB;
  const bads = [
    {...next, sizes: []}, {...next, sizes: [5, 8, 10, 12, 15]}, {...next, sizes: [5, 5, 8]}, {...next, sizes: [3, 5, 8]}, {...next, sizes: [5, 8, 16]},
    {...next, sizes: [5, 8.5]}, {...next, defaultProfileId: 'nope'}, {...next, profiles: []}, {...next, profiles: [p, p]}, {...next, extra: 1},
    {sizes: next.sizes, profiles: next.profiles},
    ...[{rollWidthMm: 200}, {rollWidthMm: 1700}, {maxLengthMm: 6000}, {gapMm: 0.5}, {gapMm: 2.3}, {bleedMm: 6}, {cornerRadiusMm: 11},
      {corner: 'SQUARE', cornerRadiusMm: 3}, {corner: 'OVAL'}, {cutLine: 'RED'}, {spotName: ''}, {spotName: '=cmd'}, {lineStyle: 'DOTTED'},
      {lineWidthPt: 0}, {lineWidthPt: 3}, {registrationMarks: 'yes'}, {pricePerSqm: -1}, {name: '=HYPERLINK()'}, {name: ''}, {id: 'Shop B'},
      {colour: 'x'}].map(x => ({...next, profiles: [{...p, ...x}], defaultProfileId: p.id}))
  ];
  for (const bad of bads)
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad).slice(0, 120));
  assert.equal(stored(h).defaultProfileId, 'shop-b-a3');
  assert.equal(stored(h).profiles.length, 2);
});

test('SP-04 a size an active person type uses cannot be removed; person types take any whole size 4–15 cm', async () => {
  const h = createAcceptanceHarness();
  // the defaults use 8 (GENERAL_OFFICER) and 5 → dropping 8 is refused
  assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, sizes: [5, 10]}}}), 'INVALID_REQUEST', 'drop 8');
  const ten = DEFAULT_STICKER_CATEGORIES.map(c => ({...c, size: c.code === 'GENERAL_OFFICER' ? 10 : c.size}));
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {sticker_categories: ten}}), 'a type uses 10 cm');
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, sizes: [5, 10]}}}), '8 is unused now');
  assert.throws(() => parseStickerCategories(ten.map(c => ({...c, size: 3}))), /INVALID_STICKER_CATEGORIES/);
  assert.throws(() => parseStickerCategories(ten.map(c => ({...c, size: 7.5}))), /INVALID_STICKER_CATEGORIES/);
  assert.equal(parseStickerCategories(ten.map(c => ({...c, size: 15})))[0].size, 15);
  // an inactive type does not hold a size
  assert.deepEqual(parseStickerPrint({...next, sizes: [5]}, []).sizes, [5]);
});
