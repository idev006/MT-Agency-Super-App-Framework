import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../src/pages/AccountSecurityPage.vue', import.meta.url), 'utf8')

describe('account security page contract', () => {
  it('uses shared page context and protected account operations', () => {
    expect(page).toContain('<PageTemplateComponent')
    expect(page).toContain('<OperationalContextStrip')
    expect(page).toContain('security.changePassword')
    expect(page).toContain('security.linkGoogle')
  })

  it('R16: the Google link card shows only when a build turns it on (no OIDC client configured)', () => {
    expect(page).toContain("import.meta.env.VITE_GOOGLE_LOGIN_ENABLED === 'true'")
    expect(page).toContain('<form v-if="googleLinkEnabled"')
  })

  it('does not persist credentials and redirects after password change', () => {
    expect(page).not.toContain('localStorage')
    expect(page).not.toContain('sessionStorage')
    expect(page).toContain("reason: 'password-changed'")
    expect(page).toContain('autocomplete="new-password"')
  })

  it('explains why initial-password sessions cannot load protected records', () => {
    expect(page).toContain('session?.mustChangePassword')
    expect(page).toContain('ต้องเปลี่ยนรหัสผ่านก่อนเริ่มงาน')
    expect(page).toContain('ระงับการอ่านและแก้ไขข้อมูลทั้งหมด')
  })
})
