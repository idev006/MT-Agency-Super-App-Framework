import { computed, ref } from 'vue'
import { defineStore } from 'pinia'

// VC-ADR-083 (UC-ADMIN-12): the maintenance window the screens show (the banner, the maintenance screen, the settings card).
// The composition root (App.vue) gives it the repository. A failed read keeps what is shown (an older backend = no window).
export const useMaintenanceStore = defineStore('maintenance', () => {
  let repository = null
  const current = ref(null) // toMaintenance() or null (not known yet)
  const phase = ref('idle') // idle | submitting | success | error
  const failureCode = ref('')
  const state = computed(() => current.value?.state || 'OFF')

  function configure(repo) { repository = repo }
  async function load() {
    if (!repository) return current.value
    try { current.value = await repository.status() } catch { /* keep what is shown */ }
    return current.value
  }
  async function run(fn) {
    phase.value = 'submitting'; failureCode.value = ''
    try { current.value = await fn(); phase.value = 'success'; return true } catch (caught) {
      failureCode.value = caught?.code || 'UNEXPECTED_ERROR'; phase.value = 'error'; return false
    }
  }
  const set = (window) => run(() => repository.set(window))
  const clear = () => run(() => repository.clear())

  return { current, state, phase, failureCode, configure, load, set, clear }
})
