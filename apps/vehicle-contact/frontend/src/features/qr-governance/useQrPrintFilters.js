// VC-ADR-042 (owner 2026-11-26: "ควร filter ได้นะ คิดในมุมมองของ actor"): the admin's jobs → filters, kept in the URL.
// weekly batch → not printed yet (default) · hand out per unit → organization · print shop per colour → person type · reprint → plate
// (split out of QrPrintPage.vue by VC-ADR-077, behaviour unchanged)
import { computed, ref } from 'vue'

export const PRINT_FILTERS = Object.freeze([['NOT_PRINTED', 'ยังไม่พิมพ์'], ['PRINTED', 'พิมพ์แล้ว'], ['ALL', 'ทั้งหมด']])
export const toFilters = (f) => ({ printState: f.print === 'ALL' ? '' : f.print, organizationId: f.org, stickerCategory: f.type, plate: f.plate })

export function useQrPrintFilters({ route, router, registry }) {
  const q = (k) => (typeof route.query[k] === 'string' ? route.query[k] : '')
  const form = ref({ print: ['NOT_PRINTED', 'PRINTED', 'ALL'].includes(q('print')) ? q('print') : 'NOT_PRINTED', org: q('org'), type: q('type'), plate: q('plate') })
  const filtered = computed(() => Boolean(form.value.org || form.value.type || form.value.plate || form.value.print !== 'ALL'))
  function applyFilters() {
    const f = form.value
    router.replace({ query: { ...route.query, print: f.print, org: f.org || undefined, type: f.type || undefined, plate: f.plate.trim() || undefined } })
    return registry.applyFilters(toFilters(f))
  }
  function clearFilters() { form.value = { print: 'ALL', org: '', type: '', plate: '' }; return applyFilters() }
  return { form, filtered, applyFilters, clearFilters }
}
