// VC-ADR-070: the print-shop profiles + sticker sizes are a system-admin setting (vc_settings sticker_print), audited,
// strict ranges; a size an active person type uses cannot be removed; person types accept any whole size in SIZE_RANGE.
// Profile v3 (VC-ADR-076): media ROLL | SHEET (paper A0–A5 + orientation), edgeMm. Profile v2: printed border, frame, padding, margin, cut position; a stored v1 row is upgraded on read.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAcceptanceHarness, assertOk, assertError} from './support/core-harness.mjs';
import {STICKER_PRINT_DEFAULTS, STICKER_PRINT_KEY, parseStickerPrint, readStickerPrint, upgradeProfile, stickerPrintSummary, CUTTERS, CUTTER_PRESETS, CUSTOM_SHEET_RANGES} from '../src/lib/domain/policies/StickerPrintPolicy.js';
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
  assert.match(audit.redacted_summary, /shop-b-a3:roll 330x480,edge=5,margin=2,pad=1.5,square,border=0.75#1a1a1a,cut=center,spot=CutContour,dashed 0.5pt,frame=0.25\/r5\+cut,marks/);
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

// VC-ADR-076 (owner 2026-12-02): "ไม่ว่าจะพิมพ์ที่ไหน ควรออกมาเหมือนกัน" + "บางร้าน ... มีขนาด A0-A4" — one layout for a roll or a sheet
test('SP-07 profile v3: the defaults add "พิมพ์เอง A4" (SHEET A4 portrait, edge 8); a sheet takes its size from the paper + orientation', async () => {
  const office = STICKER_PRINT_DEFAULTS.profiles.find(p => p.id === 'office-a4');
  assert.deepEqual({media: office.media, paper: office.paper, orientation: office.orientation, w: office.rollWidthMm, h: office.maxLengthMm, edge: office.edgeMm, name: office.name},
    {media: 'SHEET', paper: 'A4', orientation: 'PORTRAIT', w: 210, h: 297, edge: 8, name: 'พิมพ์เอง A4'});
  assert.deepEqual({media: STICKER_PRINT_DEFAULTS.profiles[0].media, edge: STICKER_PRINT_DEFAULTS.profiles[0].edgeMm}, {media: 'ROLL', edge: 5});
  const a3 = {...shopB, id: 'shop-a3-land', media: 'SHEET', paper: 'A3', orientation: 'LANDSCAPE', rollWidthMm: 999, maxLengthMm: 1, edgeMm: 6.5};
  const a0 = {...shopB, id: 'shop-a0', media: 'SHEET', paper: 'A0', orientation: 'PORTRAIT', edgeMm: 10};
  const h = createAcceptanceHarness();
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [...STICKER_PRINT_DEFAULTS.profiles, a3, a0], defaultProfileId: 'office-a4'}}}), 'save')[STICKER_PRINT_KEY];
  assert.deepEqual([saved.profiles[2].rollWidthMm, saved.profiles[2].maxLengthMm], [420, 297], 'A3 landscape = 420 × 297 whatever was sent');
  assert.deepEqual([saved.profiles[3].rollWidthMm, saved.profiles[3].maxLengthMm], [841, 1189], 'A0 portrait');
  assert.equal(stored(h).profiles[2].edgeMm, 6.5);
  const audit = h.read('vc_change_audit').filter(a => a.action === 'STICKER_PRINT_UPDATED').at(-1).redacted_summary;
  assert.match(audit, /default=roll-120.*-> .*default=office-a4;.*shop-a3-land/);
  assert.match(audit, /shop-a3-land:A3-land 420x297,edge=6.5/);
  assert.doesNotMatch(audit, /roll-120:/, 'an unchanged profile is not listed');
  assert.match(stickerPrintSummary(STICKER_PRINT_DEFAULTS), /office-a4:A4 210x297,edge=8/);
});

test('SP-08 a v2 profile (an older web app / a stored row) becomes a ROLL with the 5 mm edge; bad v3 values are refused', async () => {
  const v2 = Object.fromEntries(Object.entries(shopB).filter(([k]) => !['media', 'paper', 'orientation', 'edgeMm'].includes(k)));
  const h = createAcceptanceHarness();
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [v2]}}}), 'v2 input')[STICKER_PRINT_KEY].profiles[0];
  assert.deepEqual({media: saved.media, edge: saved.edgeMm, w: saved.rollWidthMm, h: saved.maxLengthMm}, {media: 'ROLL', edge: 5, w: 330, h: 480});
  const row = readStickerPrint({value: JSON.stringify({...next, profiles: [v2]})}).profiles[0];
  assert.deepEqual({media: row.media, edge: row.edgeMm}, {media: 'ROLL', edge: 5});
  const bads = [{media: 'PAPER'}, {paper: 'B4'}, {paper: 'a4'}, {orientation: 'UP'}, {edgeMm: 2}, {edgeMm: 21}, {edgeMm: 3.3}, {edgeMm: '5'}]
    .map(x => ({...next, profiles: [{...shopB, ...x}], defaultProfileId: shopB.id}));
  bads.push({...next, profiles: [{...v2, media: 'SHEET'}], defaultProfileId: shopB.id}); // part of v3 = a broken web app, not a v2 one
  for (const bad of bads)
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: bad}}), 'INVALID_REQUEST', JSON.stringify(bad.profiles[0]).slice(-120));
});

// VC-ADR-076 (owner "เตรียมไว้ดีกว่า จะได้ไม่ต้อง build บ่อยๆ"): the cutter software presets — set once, no rebuild per shop
test('SP-09 cutter + flatten + pagePerFile: GENERIC / opaque / one file by default; a profile from 0.9.108 gets them; presets keep marks off', async () => {
  assert.deepEqual(STICKER_PRINT_DEFAULTS.profiles.map(p => [p.cutter, p.flatten, p.pagePerFile]), [['GENERIC', true, false], ['GENERIC', true, false]]);
  assert.deepEqual(Object.keys(CUTTER_PRESETS), [...CUTTERS]);
  for (const [k, p] of Object.entries(CUTTER_PRESETS)) {
    assert.equal(p.registrationMarks, false, k + ': the cutter software adds its own marks');
    assert.equal(p.flatten, true, k + ': no transparency in the PDF');
  }
  assert.equal(CUTTER_PRESETS.ROLAND.spotName, 'CutContour'); assert.equal(CUTTER_PRESETS.MIMAKI.pagePerFile, true);
  const v3 = Object.fromEntries(Object.entries(shopB).filter(([k]) => !['cutter', 'flatten', 'pagePerFile', 'separateCutFile'].includes(k)));
  const h = createAcceptanceHarness();
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [v3]}}}), 'a 0.9.55 web app')[STICKER_PRINT_KEY].profiles[0];
  assert.deepEqual([saved.cutter, saved.flatten, saved.pagePerFile], ['GENERIC', true, false]);
  const mimaki = {...shopB, ...CUTTER_PRESETS.MIMAKI, cutter: 'MIMAKI'};
  const got = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [mimaki]}}}), 'mimaki')[STICKER_PRINT_KEY].profiles[0];
  assert.deepEqual([got.cutter, got.cutLine, got.spotName, got.pagePerFile], ['MIMAKI', 'SPOT', 'CutContour', true]);
  assert.match(stickerPrintSummary({...next, profiles: [got]}), /,mimaki,flat,1page$/);
  for (const x of [{cutter: 'HP'}, {cutter: 'roland'}, {flatten: 'yes'}, {pagePerFile: 1}])
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [{...shopB, ...x}]}}}), 'INVALID_REQUEST', JSON.stringify(x));
  assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [{...v3, cutter: 'ROLAND'}]}}}), 'INVALID_REQUEST', 'part of the output keys');
});

// owner 2026-12-02 "ทำให้รองรับ Konica minolta 84HC": a sheet press + a separate cutter
test('SP-10 digital press: SRA3 / 13x19 in / a custom (long) sheet; the DIGITAL_PRESS preset puts the cut path in its own file', async () => {
  const h = createAcceptanceHarness();
  const sra3 = {...shopB, id: 'press-sra3', media: 'SHEET', paper: 'SRA3', orientation: 'PORTRAIT', ...CUTTER_PRESETS.DIGITAL_PRESS, cutter: 'DIGITAL_PRESS'};
  const plus = {...sra3, id: 'press-plus', paper: 'SRA3PLUS'};
  const long = {...sra3, id: 'press-long', paper: 'CUSTOM', rollWidthMm: 330, maxLengthMm: 1300};
  const saved = assertOk(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [sra3, plus, long], defaultProfileId: 'press-sra3'}}}), 'press')[STICKER_PRINT_KEY].profiles;
  assert.deepEqual(saved.map(p => [p.rollWidthMm, p.maxLengthMm]), [[320, 450], [330, 483], [330, 1300]]);
  assert.deepEqual([saved[0].cutLine, saved[0].spotName, saved[0].separateCutFile, saved[0].registrationMarks], ['SPOT', 'CutContour', true, false]);
  assert.match(stickerPrintSummary({...next, profiles: [saved[2]]}), /press-long:CUSTOM 330x1300,.*,digital_press,flat,cutfile$/);
  assert.deepEqual(CUSTOM_SHEET_RANGES.maxLengthMm, [100, 5000, 1]);
  for (const x of [{paper: 'CUSTOM', rollWidthMm: 99}, {paper: 'CUSTOM', maxLengthMm: 5001}, {paper: 'SRA4'}, {separateCutFile: 'yes'}])
    assertError(assert, await h.as('sys', 'system.config.update', {values: {[STICKER_PRINT_KEY]: {...next, profiles: [{...sra3, ...x}], defaultProfileId: 'press-sra3'}}}), 'INVALID_REQUEST', JSON.stringify(x));
  assert.equal(CUTTER_PRESETS.ROLAND.separateCutFile, false, 'a print & cut machine reads the cut path in the same file');
});
