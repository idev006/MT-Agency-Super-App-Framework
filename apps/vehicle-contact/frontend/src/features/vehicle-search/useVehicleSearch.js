import { computed, ref, unref } from 'vue'
import { assertVehicleSearchRepository } from '../../application/vehicles/vehicle-search-port.js'

const AUTH_FAILURES = new Set(['UNAUTHENTICATED', 'SESSION_EXPIRED', 'SESSION_IDLE_EXPIRED'])
const RETRYABLE_FAILURES = new Set(['TIMEOUT', 'NETWORK_ERROR', 'HTTP_429', 'BUSY'])

// {plate, province} as before (trimmed, province upper case); {query} for a partial search; both = exact first
function criteriaOf(criteria) {
  const plate = String(criteria?.plate || '').trim()
  const province = String(criteria?.province || '').trim().toUpperCase()
  const query = String(criteria?.query || '').trim()
  return { ...(plate || province || !query ? { plate, province } : {}), ...(query ? { query } : {}) }
}

export function useVehicleSearch({ repository, permissions }) {
  const source = assertVehicleSearchRepository(repository)
  const phase = ref('idle')
  const result = ref(null)
  const failure = ref(null)
  const lastCriteria = ref(null)

  const permissionList = computed(() => Array.isArray(unref(permissions)) ? unref(permissions) : [])
  const canSearch = computed(() => permissionList.value.includes('vehicle.lookup'))

  function captureFailure(error) {
    const code = typeof error?.code === 'string' ? error.code : 'UNEXPECTED_ERROR'
    failure.value = { code, requestId: typeof error?.requestId === 'string' ? error.requestId : '' }
    if (code === 'FORBIDDEN') phase.value = 'forbidden'
    else if (AUTH_FAILURES.has(code)) phase.value = 'unauthenticated'
    else phase.value = RETRYABLE_FAILURES.has(code) ? 'recoverable-error' : 'error'
  }

  async function search(criteria) {
    lastCriteria.value = criteriaOf(criteria)
    result.value = null
    failure.value = null

    if (!canSearch.value) {
      phase.value = 'forbidden'
      failure.value = { code: 'FORBIDDEN', requestId: '' }
      return false
    }

    phase.value = 'loading'
    try {
      result.value = await source.lookup(lastCriteria.value, { permissions: permissionList.value })
      // VC-ADR-087: several matches → a list to choose from (no contacts until one is chosen)
      phase.value = result.value.vehicle ? 'success' : result.value.candidates?.length ? 'candidates' : 'empty'
      return true
    } catch (error) {
      captureFailure(error)
      return false
    }
  }

  function retry() {
    return lastCriteria.value ? search(lastCriteria.value) : Promise.resolve(false)
  }

  // a vehicle chosen from the list: the plate lookup for it (full view, audited like any plate lookup)
  function choose(candidate) {
    return search({ plate: candidate?.plate, province: candidate?.province })
  }

  return { phase, result, failure, canSearch, search, retry, choose }
}
