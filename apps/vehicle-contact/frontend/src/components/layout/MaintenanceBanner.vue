<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { storeToRefs } from 'pinia'
import { thaiDateTime, windowText } from '../../domain/settings/maintenance.js'
import { useMaintenanceStore } from '../../stores/maintenance.js'

// VC-ADR-083 (UC-ADMIN-12): a notice of the maintenance window. SCHEDULED: everyone sees when the system will close.
// ACTIVE: only a SYSTEM_ADMIN is still in the app (shell) — it says the others are kept out; on the sign-in page it says
// only system admins can sign in. Read again every 5 minutes.
const props = defineProps({ place: { type: String, default: 'shell' } })
const REFRESH_MS = 300000
const maintenance = useMaintenanceStore()
const { current } = storeToRefs(maintenance)
const text = computed(() => {
  const m = current.value
  if (!m || m.state === 'OFF') return ''
  if (m.state === 'SCHEDULED') return `แจ้งปิดปรับปรุงระบบ ${windowText(m)} — ${m.message}`
  return props.place === 'signin'
    ? `ระบบปิดปรับปรุงอยู่ถึง ${thaiDateTime(m.endsAt)} เฉพาะผู้ดูแลระบบเข้าสู่ระบบได้`
    : `ระบบปิดปรับปรุงอยู่ถึง ${thaiDateTime(m.endsAt)} — ผู้ใช้อื่นที่ไม่ใช่ผู้ดูแลระบบเข้าใช้งานไม่ได้`
})
let timer = 0
onMounted(() => { maintenance.load(); timer = setInterval(() => maintenance.load(), REFRESH_MS) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <div v-if="text" :class="current.state === 'ACTIVE' ? 'bg-error text-error-content' : 'bg-info text-info-content'" class="px-4 py-2 text-center text-sm font-semibold" role="note"
    :data-maintenance-banner="current.state">{{ text }}</div>
</template>
