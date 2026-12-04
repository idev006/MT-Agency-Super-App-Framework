// VC-ADR-088 PR 2: the web app sends a proof of work with every public bot-checked request (the core's own module,
// BotProof.js — one source), never with a staff request; a BOT_CHECK_FAILED answer is tried once more with a new proof.
import { describe, expect, it, vi } from 'vitest'
import { CoreApiClient } from '../src/infrastructure/api/core-api-client.js'
import { BOT_PROOF_OPS, checkBotProof, sha256HexOf } from '../../backend/core/src/lib/domain/policies/BotProof.js'
import trustedEndpoints from '../../contracts/trusted-endpoints.v1.json'

const endpoint = `${trustedEndpoints.endpoints.find((item) => item.id === 'cloud-run-core').url}/api/frontend`
const reply = (envelope) => ({ ok: true, json: async () => envelope })
const okReply = reply({ ok: true, requestId: 'r', data: { status: 'PENDING_APPROVAL' }, error: null })
const sent = (fetchImpl, i = 0) => JSON.parse(fetchImpl.mock.calls[i][1].body)

describe('BOT-W-01..03 bot proof on the public requests', () => {
  it('BOT-W-01 a public request carries a REAL proof the core accepts; staff requests and other operations carry none', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(okReply)
    const client = new CoreApiClient({ endpoint, fetchImpl })
    expect(BOT_PROOF_OPS).toEqual(['registrations.submit', 'registrations.status', 'owners.activate'])
    await client.call('registrations.status', { receiptCode: 'P6-AAAA-AA', phoneLast4: '1234' })
    const proof = sent(fetchImpl).botProof
    expect(checkBotProof({ proof, op: 'registrations.status', nowSeconds: Date.now() / 1000, sha256Hex: sha256HexOf })).toHaveLength(64)
    await client.call('registrations.submit', {}, { sessionToken: 's'.repeat(64) })
    expect(sent(fetchImpl, 1)).not.toHaveProperty('botProof')
    await client.call('campaigns.validate', {})
    expect(sent(fetchImpl, 2)).not.toHaveProperty('botProof')
  })

  it('BOT-W-02 BOT_CHECK_FAILED → one more try with a NEW proof', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(reply({ ok: false, requestId: 'r', data: null, error: { code: 'BOT_CHECK_FAILED', message: 'x' } }))
      .mockResolvedValueOnce(okReply)
    let n = 0
    const client = new CoreApiClient({ endpoint, fetchImpl, sleep: async () => {}, solveProof: async () => `1764835200.${(n++).toString(36)}` })
    await client.call('owners.activate', { receiptCode: 'P6-AAAA-AA', phone: '0812345678', newPassword: 'x'.repeat(12) })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect([sent(fetchImpl, 0).botProof, sent(fetchImpl, 1).botProof]).toEqual(['1764835200.0', '1764835200.1'])
  })

  it('BOT-W-03 the browser-side solve yields to the page while it works (it awaits the pause)', async () => {
    const { solveBotProof } = await import('../../backend/core/src/lib/domain/policies/BotProof.js')
    const pause = vi.fn(async () => {})
    await solveBotProof({ op: 'owners.activate', nowSeconds: 1764835200, chunk: 500, pause })
    expect(pause).toHaveBeenCalled()
  })
})
