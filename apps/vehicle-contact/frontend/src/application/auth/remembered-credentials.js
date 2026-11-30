// Only the username may be remembered on a device. Passwords are never written to browser storage
// (P1, 2026-11-29: the POC "remember password" option stored it in plain text in localStorage);
// the browser's own password manager still works through autocomplete="current-password".
const USERNAME_KEY = 'p6vc-remembered-username'
// the key the POC used — removed from every device the first time this version loads the sign-in page
const LEGACY_PASSWORD_KEY = 'p6vc-poc-remembered-password'

export function loadRememberedCredentials(storage = globalThis.localStorage) {
  if (!storage) return { username: '', rememberUsername: false }
  storage.removeItem(LEGACY_PASSWORD_KEY)
  const username = storage.getItem(USERNAME_KEY) || ''
  return { username, rememberUsername: Boolean(username) }
}

// VC-ADR-064 / U12: a remembered username that no longer signs in (e.g. a deleted test account) is forgotten after a
// wrong-credentials answer, so the next person does not start from a dead name. Only when it is the remembered one.
export function forgetRememberedUsername(username, storage = globalThis.localStorage) {
  if (!storage) return false
  if ((storage.getItem(USERNAME_KEY) || '') !== username) return false
  storage.removeItem(USERNAME_KEY)
  return true
}

export function saveRememberedCredentials({ username, rememberUsername }, storage = globalThis.localStorage) {
  if (!storage) return
  if (rememberUsername) storage.setItem(USERNAME_KEY, username)
  else storage.removeItem(USERNAME_KEY)
  storage.removeItem(LEGACY_PASSWORD_KEY)
}
