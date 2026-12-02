// MASTER_PLAN 2026-12-02 phase 1.2 (SOP-PUB-01/02): the reviewer finds a pending request by receipt or by part of a plate.
import { test, expect, signIn, expectNoSeriousA11y } from './fixtures.js'

test('QS-E2E-01 search by receipt, by part of a plate, nothing found, then clear', async ({ page, api }) => {
  api.addPending({ plate: 'ทด9471', province: '10' })   // receipt P6-7K3Q-9A
  api.addPending({ plate: 'กข1234', province: '30' })   // receipt P6-7K3Q-9B
  api.addPending({ plate: 'ทด5550', province: '10' })   // receipt P6-7K3Q-9C
  await signIn(page, '/#/app/registrations/review')
  const plates = page.locator('[data-queue-plate]')
  await expect(plates).toHaveCount(3)
  const box = page.locator('[data-queue-search-input]')

  await box.fill(' p6 7k3q 9b ')
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click()
  await expect(page.locator('[data-queue-search-mode]')).toContainText('P6-7K3Q-9B')
  await expect(plates).toHaveText(['กข1234'])

  await box.fill('ทด')
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click()
  await expect(plates).toHaveText(['ทด9471', 'ทด5550'])

  await box.fill('8888')
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click()
  await expect(page.locator('[data-queue-search-empty]')).toContainText('ไม่พบคำขอที่รอตรวจตามที่ค้นหา')
  await expectNoSeriousA11y(page)

  await page.getByRole('button', { name: 'ล้างการค้นหา' }).click()
  await expect(plates).toHaveCount(3)
  const sent = api.calls.filter((c) => c.op === 'registrations.listPending').map((c) => c.payload)
  expect(sent.some((p) => p.receiptCode === 'P6-7K3Q-9B' && !('plate' in p))).toBe(true)
  expect(sent.some((p) => p.plate === '8888' && !('receiptCode' in p))).toBe(true)
})
