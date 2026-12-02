# Test cases: preparing the print-shop file (QR stickers)

Owner 2026-12-02: "ในส่วนของการเตรียมไฟล์ เพื่อส่งให้ร้าน คุณสร้าง testcases ให้ครบ และ ทำ automate test".
Scope: the admin print page (`#/app/admin/qr-print`) from picking vehicles to the PDF the shop opens and "printed" being saved,
plus the print settings that shape the file (VC-ADR-070, -075, -076). Every case below runs automatically in CI
(`validate-p6vc.yml`: vitest + Playwright on desktop and phone).

Where: **U** = unit (`frontend/tests/…`, vitest) · **E** = browser end to end (`frontend/e2e/…`, Playwright, mock API, nothing
leaves the machine). Manual-only checks are listed at the end.

## 1. Pick vehicles and build the sheet

| ID | Case | Expected | Test |
|---|---|---|---|
| PICK-01 | Filters (not printed / printed / all, unit, person type, plate) are kept in the URL | reload keeps them | E `vehicle-qr.e2e.js`, U `s5-qr-print.test.js` |
| PICK-02 | At most 100 vehicles per sheet | `MAX = 100` | U `s5-qr-print.test.js` |
| PICK-03 | "พิมพ์ QR คันนี้" from the vehicle detail preselects that vehicle | sheet built for it | U `s5-qr-print.test.js`, E `vehicle-qr.e2e.js` |
| PICK-04 | Only READY vehicles with a person type go in the file | heading counts only them | E PF-E2E-01 |
| PICK-05 | Vehicles that cannot print are listed with the reason and a link to fix it | "N คันพิมพ์ไม่ได้", "ไปออก QR" | E PF-E2E-01 |
| PICK-06 | The export is mapped and codes kept only for READY items | | U `s5-qr-print.test.js` |
| PICK-07 | "กลับไปเลือกรถ" leaves without marking anything; the codes leave the page | | E PF-E2E-05 |

## 2. Layout (where each sticker sits)

| ID | Case | Expected | Test |
|---|---|---|---|
| PF-L1 | Every paper A0–A5, SRA3, SRA3+ × portrait / landscape × every size 4–15 cm | each sticker placed once, or reported unfit | U `print-file-cases.test.js` |
| PF-L2 | Page size | a sheet = the whole paper; a roll ≤ length per file, roll width | U PF-L1..5 |
| PF-L3 | Every sticker's frame box inside the page and clear of the edge (+ mark zone) | | U PF-L1..5, PF-L8 |
| PF-L4 | No two stickers overlap | | U PF-L1..5 |
| PF-L5 | "Unfit" only when the size truly cannot fit | | U PF-L1..5 |
| PF-L6 | 100 mixed stickers on the built-in profiles; 100 × 5 cm on A4 = 9 pages | | U PF-L6 |
| PF-L7 | A sticker too big for the paper is reported, never cut off; nothing to print → no page | page shows "ใหญ่เกินกระดาษ" | U PF-L7 |
| PF-L8 | Registration marks push stickers inward; a roll splits into files past the length per file | | U PF-L8, SP-W-04 |
| PF-L9 | Box = artwork + 2 × (border + padding + frame); same pitch on a roll and a sheet | | U SP-W-03, SP-PDF-06 |
| PF-L10 | Size by person type, or one size for all | | E SP-E2E-01, U `sticker-config.test.js` |

## 3. The PDF file

| ID | Case | Expected | Test |
|---|---|---|---|
| PF-P1 | Every cutter preset (GENERIC, ROLAND, MIMAKI, SUMMA, GRAPHTEC, FLEXI, DIGITAL_PRESS) | one file, one per page (pagePerFile), or print + cut files | U `print-file-cases.test.js` |
| PF-P2 | A valid PDF: opens again, not encrypted, every page the paper size | | U PF-P1..6, E PF-E2E-02 |
| PF-P3 | No fonts needed at the shop; no transparency (flatten) | no `/Type /Font`, no `/SMask` | U PF-P1..6, SP-PDF-07, E PF-E2E-02 |
| PF-P4 | The cut colour the cutter reads: none, magenta 0/100/0/0, or a named spot (CutContour, Kiss-cut) | | U PF-P1..6, SP-PDF-01/02 |
| PF-P5 | Every sticker printed exactly once; a cut file prints nothing | | U PF-P1..6, SP-PDF-09 |
| PF-P6 | Stickers across all files = stickers picked | | U PF-P1..6 |
| PF-P7 | A spot name with a space is a valid PDF name | `/Cut#20Contour` | U PF-P7 |
| PF-P8 | Roll: one file as long as its content, 120 cm wide | | U PF-P8, SP-PDF-00, E SP-E2E-04 |
| PF-P9 | Black border 1 mm 100 % K outside the artwork; frame box; no cut path by default | | U SP-PDF-00, E SP-E2E-01 |
| PF-P10 | QR as vector modules in 100 % K inside the white tile; colours converted to CMYK | | U SP-PDF-02/03 |
| PF-P11 | The face picture: ≥ 600 dpi for its size, square, one per sticker | | E PF-E2E-02 |
| PF-P12 | The type picture embedded once per type (not flattened) | | U SP-PDF-04/05 |
| PF-P13 | File names: `p6-stickers-<profile>-<date>[-<page>-of-<n>][-print/-cut].pdf` | | U PT-03, E PF-E2E-02, SP-E2E-04 |
| PF-P14 | The badge logo loaded once, or left out when switched off | | E LOGO-E2E-02/03 |

## 4. Words on the page

| ID | Case | Expected | Test |
|---|---|---|---|
| TXT-01 | Paper, pages, area and use shown | "กระดาษ A4 แนวตั้ง (210 × 297 มม.) · N หน้า …" | U PT-03, E SP-E2E-02 |
| TXT-02 | What is CMYK and what is a picture (true to the file) | "เวกเตอร์ CMYK", "ภาพ RGB 600 dpi" | U PT-04, E PF-E2E-01 |
| TXT-03 | Border, cut line, spacing, cutter, file split | | U PT-02 |
| TXT-04 | "Print at 100 % / Actual size" | | E SP-E2E-02, PF-E2E-01 |

## 5. Confirm printed

| ID | Case | Expected | Test |
|---|---|---|---|
| MARK-01 | After one file downloads, the confirm dialog opens; "ยังไม่ได้พิมพ์" closes it, nothing saved | | E SP-E2E-02/04, PF-E2E-02 |
| MARK-02 | "พิมพ์แล้ว บันทึก" marks only the vehicles in the file; result shown; back to the list | `qr.markPrinted {vehicleIds:['v1']}` | E PF-E2E-03 |
| MARK-03 | Saving fails → error in the dialog, nothing marked; retry saves | | E PF-E2E-04 |

## 6. Settings that shape the file (system admin, no deploy)

| ID | Case | Test |
|---|---|---|
| SET-01 | Ranges and defaults equal the backend; bad values rejected | U SP-W-01/02 |
| SET-02 | Older profiles (v1, v2, 0.9.55) read correctly | U SP-W-08/09/10 |
| SET-03 | A cutter preset fills only its own fields | U SP-W-10 |
| SET-04 | Adding a shop (spot, dashed, square / A3 Mimaki / digital press custom sheet) → the print page offers it | E SP-E2E-03/05/06 |
| SET-05 | Digital press papers SRA3, 13 × 19 in, custom | U SP-W-11 |

## Manual only (needs real hardware or the shop)

| ID | Case | Why not automated |
|---|---|---|
| MAN-01 | The shop opens the PDF in Illustrator / its RIP, sizes are 100 % | shop software |
| MAN-02 | Printed colours match the screen closely enough (the face is RGB, converted by the shop) | a printed sample |
| MAN-03 | The cutter follows the black border / CutContour line | a cutter |
| MAN-04 | The printed QR scans with a phone at arm's length | a printed sample |
| MAN-05 | The live page on the hosted app (done 2026-12-02, FE 0.9.58: 50 stickers → 5 A4 pages, PASS) | live login |
