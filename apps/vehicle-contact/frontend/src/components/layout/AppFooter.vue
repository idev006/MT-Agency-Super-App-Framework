<script setup>
import { storeToRefs } from 'pinia'
import packageInfo from '../../../package.json'
import { modeLabels } from '../../domain/settings/system-mode.js'
import { useSessionStore } from '../../stores/session.js'
const { systemMode } = storeToRefs(useSessionStore())
// Owner 2026-11-25: system details live on the About page, not in every footer.
</script>

<template>
  <footer class="border-t border-base-300 bg-base-100 px-4 py-3 text-center text-sm text-base-content/80 sm:px-6">
    <p>P6 Vehicle Contact · <span data-footer-mode>{{ modeLabels(systemMode).footer }}</span> · v{{ packageInfo.version }} · <RouterLink class="link" :to="{ name: 'about' }">เกี่ยวกับระบบ</RouterLink></p>
  </footer>
</template>
