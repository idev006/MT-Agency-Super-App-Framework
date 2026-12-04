import trustedEndpoints from '../../../../contracts/trusted-endpoints.v1.json'
import { READ_ONLY_OPERATIONS } from './read-only-operations.js'
import { BOT_PROOF_OPS, solveBotProof } from '../../../../backend/core/src/lib/domain/policies/BotProof.js'

const coreOrigin = trustedEndpoints.endpoints.find((item) => item.id === 'cloud-run-core')?.url
const CORE_GATEWAY_URL = coreOrigin ? `${coreOrigin}/api/frontend` : ''
// Dev-only: a local API/mock gateway. Never accepted in production builds.
const DEV_LOCAL_BRIDGE_URL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/frontend$/

export class CoreApiError extends Error {
  constructor(message, { code = 'CLIENT_ERROR', requestId = '', cause } = {}) {
    super(message, { cause })
    this.name = 'CoreApiError'
    this.code = code
    this.requestId = requestId
  }
}

// P3 (2026-11-29): one automatic retry, after a short random wait, when the request most likely never reached the core:
// Cloud Run refused it while adding an instance (HTTP 429 — never processed, so safe for every operation), or the
// network / gateway failed (connection error, HTTP 502 / 503 / 504 — the core may have processed it, so only read-only
// operations retry and a write is never sent twice). A timeout does not retry (the user would wait twice as long).
// VC-ADR-088: BOT_CHECK_FAILED is answered before the operation runs, so a second try (with a new proof) is safe too
const RETRY_ANY = new Set(['HTTP_429', 'BOT_CHECK_FAILED'])
const RETRY_READ = new Set(['NETWORK_ERROR', 'HTTP_502', 'HTTP_503', 'HTTP_504'])
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// VC-ADR-088: the proof of work a public request carries (about a second on a phone; the page stays responsive: it yields
// every few thousand tries). A random start: two requests in the same second never send the same proof.
const defaultSolveProof = (op) => solveBotProof({ op, nowSeconds: Date.now() / 1000, start: globalThis.crypto.getRandomValues(new Uint32Array(1))[0],
  pause: () => new Promise((resolve) => setTimeout(resolve, 0)) })

export class CoreApiClient {
  constructor({ endpoint, timeoutMs = 20_000, fetchImpl = globalThis.fetch, sleep = defaultSleep, retryDelayMs = () => 400 + Math.random() * 800, solveProof = defaultSolveProof } = {}) {
    this.solveProof = solveProof
    this.endpoint = endpoint
    this.timeoutMs = timeoutMs
    this.sleep = sleep
    this.retryDelayMs = retryDelayMs
    // Native window.fetch requires Window as its receiver in some browsers.
    this.fetchImpl = fetchImpl.bind(globalThis)
  }

  setEndpoint(endpoint) {
    this.endpoint = String(endpoint || '').trim()
  }

  async call(operation, payload = {}, options = {}) {
    try {
      return await this.callOnce(operation, payload, options)
    } catch (error) {
      const retryable = RETRY_ANY.has(error?.code) || (RETRY_READ.has(error?.code) && READ_ONLY_OPERATIONS.has(operation))
      if (!retryable || options.signal?.aborted) throw error
      await this.sleep(this.retryDelayMs())
      return this.callOnce(operation, payload, options)
    }
  }

  // timeoutMs: one call may wait longer than the default (the whole-system restore plan reads every backup file)
  async callOnce(operation, payload = {}, { sessionToken, signal, timeoutMs = this.timeoutMs } = {}) {
    if (!isValidApiEndpoint(this.endpoint)) {
      throw new CoreApiError('URL ของ API endpoint ไม่ถูกต้อง', { code: 'INVALID_ENDPOINT' })
    }

    const separator = operation.indexOf('.')
    if (separator < 1 || separator === operation.length - 1) {
      throw new CoreApiError('ชื่อ operation ไม่ถูกต้อง', { code: 'INVALID_OPERATION' })
    }

    // a public request (no session) to a bot-checked operation carries a proof; solved before the timeout starts
    const botProof = !sessionToken && BOT_PROOF_OPS.includes(operation) ? await this.solveProof(operation) : ''
    const requestId = globalThis.crypto?.randomUUID?.() || `web-${Date.now()}`
    const timeoutController = new AbortController()
    const timer = setTimeout(() => timeoutController.abort('timeout'), timeoutMs)
    const abortFromCaller = () => timeoutController.abort(signal?.reason)
    signal?.addEventListener('abort', abortFromCaller, { once: true })

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        redirect: 'follow',
        signal: timeoutController.signal,
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          apiVersion: 'v1',
          group: operation.slice(0, separator),
          action: operation.slice(separator + 1),
          payload,
          requestId,
          ...(sessionToken ? { sessionToken } : {}),
          ...(botProof ? { botProof } : {}),
        }),
      })

      if (!response.ok) {
        throw new CoreApiError(`ระบบตอบกลับผิดปกติ (HTTP ${response.status})`, {
          code: `HTTP_${response.status}`,
          requestId,
        })
      }

      let envelope
      try {
        envelope = await response.json()
      } catch (cause) {
        throw new CoreApiError('ระบบตอบกลับในรูปแบบที่ไม่ถูกต้อง', {
          code: 'INVALID_JSON',
          requestId,
          cause,
        })
      }

      if (!envelope || typeof envelope.ok !== 'boolean' || !('data' in envelope) || !('error' in envelope)) {
        throw new CoreApiError('รูปแบบข้อมูลตอบกลับจากระบบไม่ตรงตามสัญญา', {
          code: 'INVALID_ENVELOPE',
          requestId: envelope?.requestId || requestId,
        })
      }

      if (!envelope.ok) {
        throw new CoreApiError(envelope.error?.message || 'ระบบปฏิเสธคำขอ', {
          code: envelope.error?.code || 'API_ERROR',
          requestId: envelope.requestId || requestId,
        })
      }

      return {
        data: envelope.data,
        requestId: envelope.requestId || requestId,
      }
    } catch (error) {
      if (error instanceof CoreApiError) throw error
      if (timeoutController.signal.aborted) {
        throw new CoreApiError('การเชื่อมต่อใช้เวลานานเกินกำหนด', {
          code: signal?.aborted ? 'REQUEST_ABORTED' : 'TIMEOUT',
          requestId,
          cause: error,
        })
      }
      throw new CoreApiError('เชื่อมต่อระบบไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', {
        code: 'NETWORK_ERROR',
        requestId,
        cause: error,
      })
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abortFromCaller)
    }
  }
}

export function isValidApiEndpoint(endpoint) {
  const value = String(endpoint || '').trim()
  if (import.meta.env?.DEV && DEV_LOCAL_BRIDGE_URL.test(value)) return true
  return Boolean(CORE_GATEWAY_URL) && value === CORE_GATEWAY_URL
}
