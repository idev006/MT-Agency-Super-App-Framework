// MASTER_PLAN 2026-12-02 phase 1.1: a tab left open across a deploy asks for a lazy page chunk the new build no longer has.
// The first request for the status page's chunk is answered 404 (exactly what a removed old chunk gives); the app reloads
// itself once, to the page asked for, and the page opens — no manual reload. A chunk that stays missing is NOT reloaded
// in a loop.
import { test, expect } from './fixtures.js'

const CHUNK = /\/assets\/RegistrationStatusView-[^/]+\.js$/

test('SBR-E2E-01 a lazy page whose chunk is gone after a deploy: one automatic reload, then the page opens', async ({ page }) => {
  await page.goto('/#/signin') // the "old build" tab: already open before the page is asked for
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeVisible()
  let missing = 1
  await page.route(CHUNK, (route) => (missing-- > 0 ? route.fulfill({ status: 404, body: 'gone' }) : route.continue()))
  let loads = 0
  page.on('load', () => { loads++ })
  await page.evaluate(() => { location.hash = '#/register/status' })
  await expect(page.getByRole('heading', { name: 'ตรวจสถานะคำขอลงทะเบียน' })).toBeVisible({ timeout: 15000 })
  expect(loads, 'reloaded exactly once').toBe(1)
  expect(page.url()).toContain('#/register/status')
})

test('SBR-E2E-02 a chunk that stays missing: one reload only, no loop', async ({ page }) => {
  await page.goto('/#/signin')
  await expect(page.getByRole('heading', { name: 'เข้าสู่ระบบ' })).toBeVisible()
  await page.route(CHUNK, (route) => route.fulfill({ status: 404, body: 'gone' }))
  let loads = 0
  page.on('load', () => { loads++ })
  await page.evaluate(() => { location.hash = '#/register/status' })
  // wait for the one reload itself (a busy machine can take longer than a fixed sleep — the 2026-12-02 full-suite flake),
  // then give a loop time to show itself
  await expect.poll(() => loads, { timeout: 15000 }).toBe(1)
  await page.waitForTimeout(3000)
  expect(loads, 'one reload, then the guard holds').toBe(1)
})
