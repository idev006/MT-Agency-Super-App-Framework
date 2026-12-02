// Owner 2026-12-02 (VC-ADR-074): the Police Region 6 badge on every sticker; a system admin can switch it off
// (sticker_print.logo NONE). Where it sits and how big: domain/qr/sticker-design.js (VC-ADR-075).
export const LOGO_FILE = 'police6-logo.png' // served from the web app's public folder
export const LOGO_ASPECT = 1242 / 1266 // width / height of the badge artwork

export const logoOn = (setting) => (setting && setting.logo ? setting.logo : 'HEADER') === 'HEADER'
