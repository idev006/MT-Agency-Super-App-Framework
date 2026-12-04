// UC-ADMIN-13 (VC-ADR-090): "is this PDF one the system issued?" — the browser hashes the chosen file (SHA-256) and asks the
// core; the file itself is never sent. Shared by the user report (users drawer) and the vehicle report (audit page).
import { ref } from 'vue'

export const failureOf = (error) => ({ code: typeof error?.code === 'string' ? error.code : 'UNEXPECTED_ERROR', requestId: typeof error?.requestId === 'string' ? error.requestId : '' })
const idle = () => ({ phase: 'idle', result: null, failure: null, fileName: '' })

export function createReportCheck(source) {
  const check = ref(idle())
  async function checkFile(file) {
    if (!file) return false
    check.value = { phase: 'working', result: null, failure: null, fileName: file.name || '' }
    try {
      const result = await source.verify(await source.hashFile(file))
      check.value = { ...check.value, phase: 'done', result }; return true
    } catch (error) {
      check.value = { ...check.value, phase: 'error', failure: failureOf(error) }; return false
    }
  }
  const resetCheck = () => { check.value = idle() }
  return { check, checkFile, resetCheck }
}

// {from day, from time, to day, to time} → the core's range, or null when it cannot be right (checked before sending, by the
// core's own rule: a day covers 00:00–23:59 Bangkok, a time that minute)
export function rangeOf({ from = '', fromTime = '', to = '', toTime = '' }, edge, edgeMs) {
  const a = edge(from, fromTime), b = edge(to, toTime)
  if ((fromTime && !from) || (toTime && !to)) return null
  const start = edgeMs(a, false), end = edgeMs(b, true)
  if (Number.isNaN(start) || Number.isNaN(end) || (start !== null && end !== null && start > end)) return null
  return { from: a, to: b }
}
