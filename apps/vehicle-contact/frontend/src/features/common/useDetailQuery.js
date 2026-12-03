// VC-ADR-037 / owner 2026-12-03: the open item of a list page lives in the URL (?key=id), so the phone's Back button closes
// the full-screen detail (EntityDrawer) instead of leaving the page. open() pushes one history entry; close() goes back over
// it when this page pushed it, else replaces the URL without it.
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useDetailQuery(key) {
  const route = useRoute()
  const router = useRouter()
  let pushedHere = false
  const id = computed(() => (typeof route.query[key] === 'string' ? route.query[key] : ''))
  function open(value) {
    if (!value || id.value === value) return
    pushedHere = !id.value
    if (pushedHere) router.push({ query: { ...route.query, [key]: value } })
    else router.replace({ query: { ...route.query, [key]: value } })
  }
  function close() {
    if (!id.value) return
    if (pushedHere) { pushedHere = false; router.back(); return }
    const rest = { ...route.query }
    delete rest[key]
    router.replace({ query: rest })
  }
  return { id, open, close }
}
