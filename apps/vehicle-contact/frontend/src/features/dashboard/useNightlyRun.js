// VC-ADR-089 M2: the dashboard of whoever may read the system settings shows a warning when the nightly job has stopped
// (one settings read when the dashboard opens; quiet on any error — the settings page shows the details)
import { inject, ref, watch } from 'vue'
import { systemSettingsRepositoryKey } from '../../application/settings/system-settings-port.js'

export function useNightlyRun(permissions) {
  const repository = inject(systemSettingsRepositoryKey, null)
  const run = ref(null)
  async function load() {
    if (!repository?.get || !(permissions.value || []).includes('system.settings.read')) { run.value = null; return }
    try { run.value = (await repository.get()).settings?.nightlyRun || null }
    catch { run.value = null }
  }
  watch(() => (permissions.value || []).includes('system.settings.read'), () => { load() }, { immediate: true })
  return { run, load }
}
