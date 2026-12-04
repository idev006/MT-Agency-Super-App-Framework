// VC-ADR-087 PR 2: the officer types what they remember in one box; several matches → a list (no contacts), one → the vehicle
import { test, expect, signIn, expectNoSeriousA11y } from './fixtures.js'

test('SW-E2E-01 one box: part of a plate → a list, choose one; plate + province alias → the vehicle; too short / unclear province', async ({ page, api }) => {
  api.data.vehicles.push({ vehicleId: 'v9', plate: 'กข5678', province: '10', status: 'ACTIVE', vehicleType: 'RY01', brand: 'MAZDA', model: '2', color: 'BLUE', colorLabel: 'น้ำเงิน', vehicleTypeLabel: 'รถยนต์', createdAt: new Date().toISOString(), version: 1, qr: 'READY' })
  await signIn(page, '/#/app/vehicles/search')
  const box = page.locator('input[name="query"]')
  const lookups = () => api.calls.filter((c) => c.op === 'vehicles.lookup').map((c) => c.payload)

  await box.fill('กข')
  await expect(page.locator('[data-understood]')).toHaveText('ระบบเข้าใจว่า: หมวด กข · ทุกจังหวัด')
  await box.press('Enter')
  const list = page.locator('[data-candidates]')
  await expect(list.getByRole('heading')).toHaveText('พบ 2 คัน')
  await expect(list.getByRole('button')).toHaveCount(2)
  await expect(page.locator('a[href^="tel:"]')).toHaveCount(0) // no contacts before a vehicle is chosen
  await expectNoSeriousA11y(page)
  await list.getByRole('button', { name: /กข5678/ }).click()
  await expect(page.locator('#vehicle-result-title')).toHaveText('กข5678')
  await expect(page.locator('a[href^="tel:"]').first()).toBeVisible()
  expect(lookups().slice(-2)).toEqual([{ query: 'กข' }, { plate: 'กข5678', province: '10' }])

  await box.fill('กข ๑๒๓๔ โคราช')
  await expect(page.locator('[data-understood]')).toHaveText('ระบบเข้าใจว่า: หมวด กข · เลข 1234 · นครราชสีมา')
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click()
  await expect(page.locator('#vehicle-result-title')).toHaveText('กข1234')
  expect(lookups().at(-1)).toEqual({ plate: 'กข1234', province: '30' }) // a full plate + province: the exact lookup, not a partial search

  const before = lookups().length
  await box.fill('12')
  await box.press('Enter')
  await expect(page.getByRole('alert')).toContainText('อย่างน้อย 3 หลัก')
  expect(lookups().length).toBe(before) // nothing sent

  await box.fill('กข 1234 สุ')
  await box.press('Enter')
  const choices = page.locator('[data-province-choices]')
  await expect(choices.getByRole('button', { name: 'สุรินทร์' })).toBeVisible()
  await choices.getByRole('button', { name: 'สุรินทร์' }).click()
  await expect(page.getByRole('heading', { name: 'ไม่พบยานพาหนะ' })).toBeVisible()
  expect(lookups().slice(-2)).toEqual([{ plate: 'กข1234', province: '32' }, { query: 'กข 1234 สุรินทร์' }])
})
