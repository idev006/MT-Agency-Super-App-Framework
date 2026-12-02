// VC-ADR-070: the print-shop profiles + sticker sizes are a system-admin setting (vc_settings sticker_print), audited,
// strict ranges; a size an active person type uses cannot be removed; person types accept any whole size in SIZE_RANGE.
// Profile v2: printed border, frame, padding, margin, cut position; a stored v1 row is upgraded on read.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {STICKER_PRINT_DEFAULTS, STICKER_PRINT_KEY, parseStickerPrint, readStickerPrint, upgradeProfile} from '../src/lib/domain/policies/StickerPrintPolicy.js';
import {DEFAULT_STICKER_CATEGORIES, parseStickerCategories} from '../src/lib/domain/policies/StickerCategoryPolicy.js';

const shopB = {...STICKER_PRINT_DEFAULTS.profiles[0], id: 'shop-b-a3', name: 'ร้าน B แผ่น A3', rollWidthMm: 330, maxLengthMm: 480, marginMm: 2,
  paddingMm: 1.5, corner: 'SQUARE', cornerRadiusMm: 0, borderMm: 0.75, borderHex: '#1a1a1a', cutPosition: 'CENTER', cutLine: 'SPOT',
  lineStyle: 'DASHED', lineWidthPt: 0.5, frame: true, frameCut: true, registrationMarks: true, pricePerSqm: 180};
const next = {sizes: [10, 5, 8], profiles: [STICKER_PRINT_DEFAULTS.profiles[0], shopB], defaultProfileId: 'shop-b-a3'};
const stored = h => { const r = h.read('vc_settings').find(x => x.key === STICKER_PRINT_KEY); return r ? JSON.parse(r.value) : null; };

test('SP-01 defaults before anything is stored: sizes 5/8/10, the 120 cm roll, 1 mm black border outside the artwork (the cut guide), no cut path, frame, padding 2, margin 3', async () => {
  const h = createAcceptanceHarness();
  const got = assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[STICKER_PRINT_KEY];
  assert.deepEqual(got, STICKER_PRINT_DEFAULTS);
  assert.deepEqual(got.sizes, [5, 8, 10]);
  assert.deepEqual(Object.fromEntries(['rollWidthMm', 'borderMm', 'borderHex', 'cutPosition', 'frame', 'frameCut', 'paddingMm', 'marginMm', 'cutLine', 'lineStyle']
    .map(k => [k, got.profiles[0][k]])), {rollWidthMm: 1200, borderMm: 1, borderHex: '#000000', cutPosition: 'OUTER', frame: true, frameCut: false,
    paddingMm: 2, marginMm: 3, cutLine: 'NONE', lineStyle: 'SOLID'});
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
  assert.match(audit.redacted_summary, /shop-b-a3:330x480,margin=2,pad=1.5,square,border=0.75#1a1a1a,cut=center,spot=CutContour,dashed 0.5pt,frame=0.25\/r5\+cut,marks/);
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
    ...[{rollWidthMm: 200}, {rollWidthMm: 1700}, {maxLengthMm: 6000}, {marginMm: 21}, {marginMm: 2.3}, {paddingMm: 11}, {bleedMm: 6}, {cornerRadiusMm: 11},
      {corner: 'ROUND', cornerRadiusMm: 11}, {cornerRadiusMm: 3}, {corner: 'OVAL'}, {borderMm: 4}, {borderMm: 0.3}, {borderHex: 'black'},
      {cutPosition: 'MIDDLE'}, {cutPosition: 'INNER'}, {cutLine: 'RED'}, {spotName: ''}, {spotName: '=cmd'}, {lineStyle: 'DOTTED'}, {lineWidthPt: 0}, {lineWidthPt: 3},
      {frame: 'yes'}, {frameBorderMm: 3.5}, {frameBorderMm: 0.33}, {frameRadiusMm: 21}, {frameLineWidthPt: 0.25}, {frameHex: '#zzzzzz'}, {frame: false, frameCut: true}, {registrationMarks: 'yes'}, {pricePerSqm: -1},
      {name: '=HYPERLINK()'}, {name: ''}, {id: 'Shop B'}, {gapMm: 3}].map(x => ({...next, profiles: [{...p, ...x}], defaultProfileId: p.id}))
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

test('SP-05 a stored v1 row (live since 0.9.91: gapMm, bleed, no border / frame) is upgraded on read and prints as before', async () => {
  const v1 = {id: 'roll-120', name: 'ม้วน 120 ซม.', rollWidthMm: 1200, maxLengthMm: 1000, gapMm: 3, bleedMm: 2, corner: 'ROUND', cornerRadiusMm: 3,
    cutLine: 'MAGENTA', spotName: 'CutContour', lineStyle: 'SOLID', lineWidthPt: 0.25, registrationMarks: false, pricePerSqm: null};
  const h = createAcceptanceHarness();
  h.store.insert('vc_settings', {key: STICKER_PRINT_KEY, value: JSON.stringify({sizes: [5, 8, 10], profiles: [v1], defaultProfileId: 'roll-120'}), updated_by: 't', updated_at: 't'});
  const got = assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[STICKER_PRINT_KEY].profiles[0];
  assert.deepEqual({margin: got.marginMm, pad: got.paddingMm, bleed: got.bleedMm, border: got.borderMm, frame: got.frame, has: 'gapMm' in got},
    {margin: 3, pad: 0, bleed: 2, border: 0, frame: false, has: false});
  assert.equal(upgradeProfile(got), got, 'a v2 profile is left as it is');
  // the next save stores v2 (the web app sends what it read)
  assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {sizes: [5, 8, 10], profiles: [got], defaultProfileId: 'roll-120'}}}), 'save v2');
  assert.equal(stored(h).profiles[0].marginMm, 3);
});

// owner 2026-12-02 (design A approved): the Police Region 6 badge at the top left of every sticker — a setting
test('SP-06 logo: HEADER by default; a row or a web app without it → HEADER; NONE turns it off, audited; anything else refused', async () => {
  assert.equal(STICKER_PRINT_DEFAULTS.logo, 'HEADER');
  assert.equal(readStickerPrint({value: JSON.stringify(next)}).logo, 'HEADER', 'a stored row from before the logo keeps its profiles and gets HEADER');
  assert.equal(readStickerPrint({value: JSON.stringify(next)}).profiles.length, 2);
  const h = createAcceptanceHarness();
  assert.equal(assertOk(assert, await h.as('sys', 'system.config.get', {}), 'get')[STICKER_PRINT_KEY].logo, 'HEADER');
  assert.equal(assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: next}}), 'old shape')[STICKER_PRINT_KEY].logo, 'HEADER');
  const off = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, logo: 'NONE'}}}), 'none')[STICKER_PRINT_KEY];
  assert.equal(off.logo, 'NONE'); assert.equal(stored(h).logo, 'NONE');
  assert.match(h.read('vc_change_audit').filter(a => a.action === 'STICKER_PRINT_UPDATED').at(-1).redacted_summary, /logo=none/);
  for (const bad of ['FOOTER', 'header', '', null, true])
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, logo: bad}}}), 'INVALID_REQUEST', String(bad));
  assert.throws(() => parseStickerPrint({...next, logo: 'HEADER', extra: 1}), /INVALID_SETTING_VALUE/);
});
