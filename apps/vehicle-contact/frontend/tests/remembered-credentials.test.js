import { describe, expect, it } from 'vitest'
import { loadRememberedCredentials, saveRememberedCredentials } from '../src/application/auth/remembered-credentials.js'

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key) }
}

describe('remembered credentials: username only, never a password', () => {
  it('remembers the username and nothing else', () => {
    const storage = memoryStorage()
    saveRememberedCredentials({ username: 'staff', password: 'secret', rememberUsername: true, rememberPassword: true }, storage)
    expect(loadRememberedCredentials(storage)).toEqual({ username: 'staff', rememberUsername: true })
    expect([...storage.data.values()]).not.toContain('secret')
  })

  it('forgets the username after opt-out', () => {
    const storage = memoryStorage()
    saveRememberedCredentials({ username: 'staff', rememberUsername: true }, storage)
    saveRememberedCredentials({ username: 'staff', rememberUsername: false }, storage)
    expect(loadRememberedCredentials(storage)).toEqual({ username: '', rememberUsername: false })
  })

  it('wipes a password the old POC option left on the device', () => {
    const storage = memoryStorage({ 'p6vc-remembered-username': 'staff', 'p6vc-poc-remembered-password': 'old-secret' })
    expect(loadRememberedCredentials(storage)).toEqual({ username: 'staff', rememberUsername: true })
    expect(storage.data.has('p6vc-poc-remembered-password')).toBe(false)
  })
})
