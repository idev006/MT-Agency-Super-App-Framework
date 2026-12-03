// the line icons AppIcon draws (24×24, stroke): name → SVG path list. ICON_NAMES = the names a caller may use (one list).
export const ICON_PATHS = Object.freeze({
  dashboard: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'],
  connection: ['M8 12h8', 'M12 8v8', 'M5.5 5.5a9 9 0 0 0 0 13', 'M18.5 5.5a9 9 0 0 1 0 13'],
  account: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M4 21a8 8 0 0 1 16 0'],
  registration: ['M9 11l2 2 4-4', 'M6 3h12v18H6z', 'M9 3V1h6v2'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M22 21v-2a4 4 0 0 0-3-3.87'],
  organizations: ['M3 21h18', 'M5 21V8l7-5 7 5v13', 'M9 21v-6h6v6'],
  campaigns: ['M3 11v2', 'M6 9v6l11 4V5L6 9Z', 'M10 16v4'],
  qr: ['M3 3h6v6H3z', 'M15 3h6v6h-6z', 'M3 15h6v6H3z', 'M15 15h2v2h-2z', 'M19 15h2v6h-6v-2'],
  settings: ['M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M12 2v3', 'M12 19v3', 'M4.93 4.93l2.12 2.12', 'M16.95 16.95l2.12 2.12', 'M2 12h3', 'M19 12h3', 'M4.93 19.07l2.12-2.12', 'M16.95 7.05l2.12-2.12'],
  retention: ['M4 7h16', 'M9 11v6', 'M15 11v6', 'M6 7l1 14h10l1-14', 'M9 7V4h6v3'],
  audit: ['M9 11l2 2 4-4', 'M6 3h12v18H6z'],
  previous: ['m15 18-6-6 6-6'],
  next: ['m9 18 6-6-6-6'],
  add: ['M12 5v14', 'M5 12h14'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z'],
  // owner 2026-12-04: the vehicle search menu has an icon (a magnifier); ยานพาหนะของฉัน a car
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'm21 21-4.35-4.35'],
  vehicle: ['M5 17H3v-5l2-5h14l2 5v5h-2', 'M3 12h18', 'M9 17h6', 'M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z', 'M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
})
export const ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS))
