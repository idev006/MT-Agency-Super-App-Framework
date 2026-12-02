// MASTER_PLAN 2026-12-02 phase 1.1: a tab left open across a Pages deploy still runs the old build; its next lazy page asks
// for a chunk file the new build no longer has ("Failed to fetch dynamically imported module") and the navigation sticks
// until the user reloads by hand (seen in the live proofs of VC-ADR-070/071). Fix: on such an error, reload once — to the
// page the user was going to — so the browser takes the new build. A second failure within RELOAD_GUARD_MS is NOT reloaded
// again (no reload loop when the server itself is broken); the error then surfaces as before.
export const RELOAD_GUARD_MS = 30000
export const RELOAD_KEY = 'p6vc-stale-build-reload-at'

const CHUNK_ERROR = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk [\w-]+ failed/i

export function isStaleBuildError(error) {
  if (!error) return false
  if (error.name === 'ChunkLoadError') return true
  return CHUNK_ERROR.test(String(error.message || error))
}

// returns true when it reloaded (the caller stops), false when the guard held it back
export function reloadOnce({ win = globalThis.window, storage = globalThis.sessionStorage, now = Date.now, target = null } = {}) {
  let last = 0
  try { last = Number(storage?.getItem(RELOAD_KEY)) || 0 } catch { last = 0 }
  if (now() - last < RELOAD_GUARD_MS) return false
  try { storage?.setItem(RELOAD_KEY, String(now())) } catch { /* private mode: reload anyway, the guard is best effort */ }
  if (target && win.location.hash !== target) win.location.assign(target)
  else win.location.reload()
  return true
}

export function installStaleBuildReload({ router, win = globalThis.window, storage = globalThis.sessionStorage, now = Date.now } = {}) {
  // Vite: a failed preload of a lazy chunk — prevent the default throw only when a reload really happens
  win.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce({ win, storage, now })) event.preventDefault()
  })
  // Vue Router: a lazy page component that cannot load — go straight to the page the user asked for (hash history)
  router.onError((error, to) => {
    if (!isStaleBuildError(error)) return
    reloadOnce({ win, storage, now, target: to?.fullPath ? '#' + to.fullPath : null })
  })
}
