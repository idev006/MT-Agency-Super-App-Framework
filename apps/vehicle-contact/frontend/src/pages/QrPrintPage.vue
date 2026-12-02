<script setup>
import { inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import OperationalContextStrip from '../components/page/OperationalContextStrip.vue'
import PageTemplateComponent from '../components/page/PageTemplateComponent.vue'
import QrPrintPicker from '../features/qr-governance/components/QrPrintPicker.vue'
import QrPrintSheetPanel from '../features/qr-governance/components/QrPrintSheetPanel.vue'
import { STICKER_PRINT_DEFAULTS } from '../domain/qr/sticker-print.js'
import { vehicleRegistryRepositoryKey } from '../application/vehicles/vehicle-registry-port.js'
import { qrGovernanceRepositoryKey } from '../application/qr/qr-governance-port.js'
import { useVehicleRegistry } from '../features/vehicle-registry/useVehicleRegistry.js'
import { toFilters, useQrPrintFilters } from '../features/qr-governance/useQrPrintFilters.js'
import { useSessionStore } from '../stores/session.js'

// S5 (owner 2026-11-25: "หน้าที่ผู้ใช้สามารถสั่ง export qr ของรถที่เลือกได้ เพื่อนำไปให้โรงพิมพ์ จัดพิมพ์").
// Pick vehicles from the approved registry (QrPrintPicker) → fetch their ACTIVE codes (qr.export, audited) → pick a print
// profile → preview → download the PDF the app builds → confirm printed (QrPrintSheetPanel). VC-ADR-076 (owner 2026-12-02
// "ไม่ว่าจะพิมพ์ที่ไหน ควรออกมาเหมือนกัน"): ONE layout and ONE file for every printer — a shop's roll, a shop's sheet (A0–A5) or the
// office printer ("พิมพ์เอง A4"); the browser's own print is gone. Codes stay in memory only. VC-ADR-077: this page only wires
// the two steps together.
const MAX = 100
const auth = useSessionStore()
const { roles, session, transport, permissions } = storeToRefs(auth)
const registry = useVehicleRegistry({ repository: inject(vehicleRegistryRepositoryKey), permissions, withOptions: true })
const qrRepository = inject(qrGovernanceRepositoryKey)
const route = useRoute()
const filters = useQrPrintFilters({ route, router: useRouter(), registry })

const selected = ref(new Map()) // vehicleId -> { plate, province }
const phase = ref('idle') // idle | loading | ready | error
const failure = ref('')
const results = ref([])
const stickerPrint = ref(STICKER_PRINT_DEFAULTS)
async function prepare() {
  if (!selected.value.size) return
  phase.value = 'loading'; failure.value = ''
  try {
    const ids = [...selected.value.keys()]
    if (typeof qrRepository.exportSheet === 'function') {
      const sheet = await qrRepository.exportSheet(ids)
      results.value = sheet.items; stickerPrint.value = sheet.stickerPrint
    } else results.value = await qrRepository.exportCodes(ids)
    phase.value = 'ready'
  }
  catch (error) { failure.value = error?.code || 'QR_EXPORT_FAILED'; phase.value = 'error' }
}
function clearSheet() { results.value = []; phase.value = 'idle' }
const markResult = ref(null)
async function printed(result) { markResult.value = result; selected.value = new Map(); clearSheet(); await registry.load() }

onMounted(async () => {
  registry.pageSize.value = 50 // UX: fewer pages to go through
  registry.filters.value = toFilters(filters.form.value)
  await registry.load()
  // From the vehicle detail ("พิมพ์ QR คันนี้"): ?vehicle=<id> preselects that vehicle.
  const pre = typeof route.query.vehicle === 'string' ? route.query.vehicle : ''
  if (pre) { selected.value = new Map([[pre, { plate: '', province: '' }]]); await prepare() }
})
onBeforeUnmount(() => { results.value = [] }) // codes never outlive the page
</script>

<template>
  <PageTemplateComponent eyebrow="การกำกับดูแล" title="พิมพ์ QR" description="1. กรองแล้วเลือกรถ  2. สร้างแผ่น QR  3. เลือกที่พิมพ์แล้วดาวน์โหลดไฟล์ PDF  4. ยืนยันว่าพิมพ์แล้ว ทุกการส่งออกถูกบันทึกใน Audit">
    <template #breadcrumbs><RouterLink class="link" :to="{ name: 'dashboard' }">ภาพรวม</RouterLink><span aria-hidden="true"> / </span><span aria-current="page">พิมพ์ QR</span></template>
    <template #context><OperationalContextStrip :roles="roles" :transport="transport" :expires-at="session?.expiresAt" /></template>

    <div v-if="markResult" class="alert alert-success mb-4" role="status" data-mark-result>
      <span>บันทึกว่าพิมพ์แล้ว {{ markResult.marked }} คัน<template v-if="markResult.skipped.length"> · ข้าม {{ markResult.skipped.length }} คัน (ไม่มี QR ที่ใช้งาน)</template></span>
      <button class="btn btn-ghost btn-sm" type="button" @click="markResult = null">ปิด</button>
    </div>
    <QrPrintPicker v-if="phase !== 'ready'" v-model:selected="selected" :registry="registry" :filters="filters" :max="MAX" :phase="phase" :failure="failure" @prepare="prepare" />
    <QrPrintSheetPanel v-else :results="results" :sticker-print="stickerPrint" @back="clearSheet" @printed="printed" />
  </PageTemplateComponent>
</template>
