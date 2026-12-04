import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

// Bug 2026-12-04 "กดจำ แต่ครั้งหน้ายังต้องใส่รหัสเอง": the app never stores the password (P1), so the browser's
// password manager must be able to save and fill it.
const form = readFileSync(new URL('../src/components/auth/SignInForm.vue', import.meta.url), 'utf8')

describe('SIGNIN-PM sign-in form works with browser password managers', () => {
  it('SIGNIN-PM-01 username and password fields carry name, id and autocomplete', () => {
    expect(form).toMatch(/id="p6vc-username"[^>]*name="username"[^>]*autocomplete="username"/)
    expect(form).toMatch(/id="p6vc-password"[^>]*name="password"[^>]*autocomplete="current-password"/)
  })
  it('SIGNIN-PM-02 the password stays in the field until the page changes (browsers read it then)', () => {
    expect(form).not.toMatch(/form\.password\s*=\s*''/)
  })
  it('SIGNIN-PM-03 the app still never writes the password to storage, and says so', () => {
    expect(form).not.toMatch(/localStorage|sessionStorage/)
    expect(form).toContain('ระบบไม่เก็บรหัสผ่านเอง')
  })
})
