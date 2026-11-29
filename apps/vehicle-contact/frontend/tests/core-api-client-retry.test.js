// P3 (2026-11-29): the client retries once when the request most likely never reached the core, and never sends a write twice.
import { describe, expect, it, vi } from 'vitest'
import { CoreApiClient } from '../src/infrastructure/api/core-api-client.js'
import { READ_ONLY_OPERATIONS } from '../src/infrastructure/api/read-only-operations.js'
import { DTO_OPERATIONS } from '../../backend/core/src/lib/api/dto/OperationPayloadValidator.js'
import trustedEndpoints from '../../contracts/trusted-endpoints.v1.json'

const endpoint = `${trustedEndpoints.endpoints.find((item) => item.id === 'cloud-run-core').url}/api/frontend`
const okAnswer = { ok: true, json: async () => ({ ok: true, requestId: 'r', data: { fine: true }, error: null }) }
const status = (code) => ({ ok: false, status: code, json: async () => ({}) })
const networkDown = () => Promise.reject(new TypeError('Failed to fetch'))
const client = (fetchImpl) => new CoreApiClient({ endpoint, fetchImpl, sleep: vi.fn(async () => {}), retryDelayMs: () => 0 })

describe('one automatic retry', () => {
  it('a read retries once after a network failure and succeeds', async () => {
    const fetchImpl = vi.fn().mockImplementationOnce(networkDown).mockResolvedValueOnce(okAnswer)
    await expect(client(fetchImpl).call('vehicles.lookup', { plate: 'x', province: 'y' })).resolves.toMatchObject({ data: { fine: true } })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('a read retries after 502 / 503 / 504, and the second failure is reported', async () => {
    for (const code of [502, 503, 504]) {
      const fetchImpl = vi.fn().mockResolvedValue(status(code))
      await expect(client(fetchImpl).call('vehicles.list', {})).rejects.toMatchObject({ code: `HTTP_${code}` })
      expect(fetchImpl).toHaveBeenCalledTimes(2)
    }
  })

  it('a write is NOT sent twice after a network failure or a gateway error', async () => {
    for (const fail of [networkDown, () => Promise.resolve(status(503))]) {
      const fetchImpl = vi.fn().mockImplementation(fail)
      await expect(client(fetchImpl).call('vehicles.update', { vehicleId: 'v' })).rejects.toBeTruthy()
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    }
  })

  it('HTTP 429 (Cloud Run refused it, never processed) retries every operation, writes included', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(status(429)).mockResolvedValueOnce(okAnswer)
    await expect(client(fetchImpl).call('vehicles.update', { vehicleId: 'v' })).resolves.toBeTruthy()
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('no retry for an API refusal, a timeout or a caller abort', async () => {
    const refused = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ ok: false, requestId: 'r', data: null, error: { code: 'FORBIDDEN', message: 'no' } }) })
    await expect(client(refused).call('vehicles.list', {})).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(refused).toHaveBeenCalledTimes(1)
    const controller = new AbortController(); controller.abort('user')
    const aborted = vi.fn().mockImplementation(networkDown)
    await expect(client(aborted).call('vehicles.list', {}, { signal: controller.signal })).rejects.toBeTruthy()
    expect(aborted).toHaveBeenCalledTimes(1)
  })

  it('every read-only name exists on the core, and none is a write', () => {
    // system.health is answered by the router itself (no DTO entry)
    expect([...READ_ONLY_OPERATIONS].filter((op) => op !== 'system.health' && !DTO_OPERATIONS.includes(op))).toEqual([])
    const writes = /\.(create|update|submit|review|revoke|issue|replace|approve|execute|cancel|suspend|reactivate|assignRoles|resetPassword|markPrinted|export|upload|disable|enable|login|logout|changePassword|linkGoogle|googleLogin|preview)$/
    expect([...READ_ONLY_OPERATIONS].filter((op) => writes.test(op))).toEqual([])
  })
})
