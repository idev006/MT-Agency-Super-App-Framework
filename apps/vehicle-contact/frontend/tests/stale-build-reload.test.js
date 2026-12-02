import { describe, expect, it, vi } from 'vitest'
import { installStaleBuildReload, isStaleBuildError, reloadOnce, RELOAD_GUARD_MS, RELOAD_KEY } from '../src/infrastructure/runtime/stale-build-reload.js'

const memoryStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m } }
const fakeWindow = (hash = '#/app/dashboard') => {
  const listeners = {}
  return {
    location: { hash, assign: vi.fn(), reload: vi.fn() },
    addEventListener: (type, fn) => { listeners[type] = fn },
    fire: (type, event) => listeners[type](event),
  }
}
const fakeRouter = () => { let handler = null; return { onError: (fn) => { handler = fn }, fail: (e, to) => handler(e, to) } }

describe('stale build reload (MASTER_PLAN phase 1.1)', () => {
  it('SBR-01 recognises the browsers\' messages for a chunk the new build no longer has', () => {
    expect(isStaleBuildError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/Page-abc.js'))).toBe(true)
    expect(isStaleBuildError(new TypeError('Importing a module script failed.'))).toBe(true)
    expect(isStaleBuildError(new Error('error loading dynamically imported module'))).toBe(true)
    expect(isStaleBuildError(Object.assign(new Error('x'), { name: 'ChunkLoadError' }))).toBe(true)
    expect(isStaleBuildError(new Error('FORBIDDEN'))).toBe(false)
    expect(isStaleBuildError(null)).toBe(false)
  })

  it('SBR-02 a failed lazy page reloads once, straight to the page the user asked for', () => {
    const win = fakeWindow(); const storage = memoryStorage(); const router = fakeRouter()
    installStaleBuildReload({ router, win, storage, now: () => 1000000 })
    router.fail(new TypeError('Failed to fetch dynamically imported module: /assets/RegistrationReviewPage-1.js'), { fullPath: '/app/registrations/review' })
    expect(win.location.assign).toHaveBeenCalledWith('#/app/registrations/review')
    expect(storage.getItem(RELOAD_KEY)).toBe('1000000')
  })

  it('SBR-03 no reload loop: a second failure inside the guard window is left to surface', () => {
    const win = fakeWindow(); const storage = memoryStorage(); let t = 1000000
    const router = fakeRouter(); installStaleBuildReload({ router, win, storage, now: () => t })
    router.fail(new TypeError('Importing a module script failed.'), { fullPath: '/app/vehicles' })
    t += RELOAD_GUARD_MS - 1
    router.fail(new TypeError('Importing a module script failed.'), { fullPath: '/app/vehicles' })
    expect(win.location.assign).toHaveBeenCalledTimes(1)
    t += 2
    expect(reloadOnce({ win, storage, now: () => t, target: '#/app/vehicles' })).toBe(true)
  })

  it('SBR-04 other router errors are not touched; the Vite preload event reloads (and is prevented) only when it reloads', () => {
    const win = fakeWindow(); const storage = memoryStorage(); const router = fakeRouter()
    installStaleBuildReload({ router, win, storage, now: () => 5000000 })
    router.fail(new Error('NAVIGATION_GUARD_FAILED'), { fullPath: '/app/x' })
    expect(win.location.assign).not.toHaveBeenCalled()
    const event = { preventDefault: vi.fn() }
    win.fire('vite:preloadError', event)
    expect(win.location.reload).toHaveBeenCalledTimes(1); expect(event.preventDefault).toHaveBeenCalledTimes(1)
    const again = { preventDefault: vi.fn() }
    win.fire('vite:preloadError', again)
    expect(win.location.reload).toHaveBeenCalledTimes(1); expect(again.preventDefault).not.toHaveBeenCalled()
  })

  it('SBR-05 same page (hash already the target) → a plain reload', () => {
    const win = fakeWindow('#/app/vehicles'); const storage = memoryStorage()
    expect(reloadOnce({ win, storage, now: () => 9000000, target: '#/app/vehicles' })).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1); expect(win.location.assign).not.toHaveBeenCalled()
  })
})
