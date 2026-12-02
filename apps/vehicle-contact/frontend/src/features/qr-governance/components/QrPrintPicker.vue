<script setup>
// Step 1 of the print page: filter the approved registry and pick up to `max` vehicles (split out of QrPrintPage.vue by
// VC-ADR-077, behaviour unchanged). The page owns the registry, the filters and the selection; this shows them.
import { computed, inject, ref } from 'vue'
import DataTable from '../../../components/common/DataTable.vue'
import PaginationControl from '../../../components/common/PaginationControl.vue'
import { vehicleRegistryRepositoryKey } from '../../../application/vehicles/vehicle-registry-port.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { PRINT_FILTERS } from '../useQrPrintFilters.js'

const props = defineProps({
  registry: { type: Object, required: true },
  filters: { type: Object, required: true },
  selected: { type: Map, required: true },
  max: { type: Number, required: true },
  phase: { type: String, required: true },
  failure: { type: String, default: '' },
})
const emit = defineEmits(['update:selected', 'prepare'])
const vehicleRepository = inject(vehicleRegistryRepositoryKey)
const { form, filtered, applyFilters, clearFilters } = props.filters
const registry = props.registry
const MAX = props.max

const pageIds = computed(() => registry.vehicles.value.map((v) => v.vehicleId))
const allOnPage = computed(() => pageIds.value.length > 0 && pageIds.value.every((id) => props.selected.has(id)))
const pick = (map, v) => map.set(v.vehicleId, { plate: v.plate, province: v.province })
function toggle(v) {
  const next = new Map(props.selected)
  if (next.has(v.vehicleId)) next.delete(v.vehicleId)
  else if (next.size < MAX) pick(next, v)
  emit('update:selected', next)
}
// UX 2026-11-26: picking 21 vehicles took 3 pages × "เลือกทั้งหน้า". Select every approved vehicle (≤ MAX) at once.
const allPhase = ref('idle')
async function selectAll() {
  allPhase.value = 'loading'
  try {
    const next = new Map(props.selected)
    for (let p = 1; next.size < MAX; p++) {
      const r = await vehicleRepository.list({ page: p, pageSize: 100, filters: registry.filters.value })
      for (const v of r.vehicles) if (next.size < MAX) pick(next, v)
      if (p >= (r.pagination?.totalPages || 1)) break
    }
    emit('update:selected', next); allPhase.value = 'idle'
  } catch { allPhase.value = 'error' }
}
function togglePage() {
  const next = new Map(props.selected)
  if (allOnPage.value) for (const id of pageIds.value) next.delete(id)
  else for (const v of registry.vehicles.value) if (next.size < MAX) pick(next, v)
  emit('update:selected', next)
}
const columns = [
  { key: 'pick', label: 'เลือก', kind: 'actions' },
  { key: 'plate', label: 'ทะเบียน', kind: 'name' },
  // VC-ADR-042: what the printer decides on comes first (print state, unit, sticker colour)
  { key: 'qrPrintState', label: 'สถานะการพิมพ์', kind: 'nowrap' },
  { key: 'organizationName', label: 'หน่วยงาน', kind: 'text' },
  { key: 'stickerCategory', label: 'ประเภทผู้ใช้รถ', kind: 'nowrap' },
  { key: 'province', label: 'จังหวัด', kind: 'nowrap' },
  { key: 'model', label: 'ยี่ห้อ / รุ่น', kind: 'text' }, { key: 'color', label: 'สี', kind: 'nowrap' },
]
const dateText = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '' }
</script>

<template>
  <section aria-labelledby="qr-pick-title">
    <form class="mb-4 flex flex-wrap items-end gap-3 rounded-box border border-base-300 bg-base-100 p-3" role="search" aria-label="กรองรถสำหรับพิมพ์ QR" data-print-filters @submit.prevent="applyFilters">
      <label class="field-stack"><span class="label-text text-sm font-semibold">สถานะการพิมพ์</span>
        <select v-model="form.print" class="select select-bordered select-sm" data-filter="print" @change="applyFilters"><option v-for="[v, t] in PRINT_FILTERS" :key="v" :value="v">{{ t }}</option></select></label>
      <label class="field-stack"><span class="label-text text-sm font-semibold">หน่วยงาน</span>
        <select v-model="form.org" class="select select-bordered select-sm max-w-xs" data-filter="org" @change="applyFilters"><option value="">ทุกหน่วยงาน</option>
          <option v-for="o in registry.filterOptions.value?.organizations || []" :key="o.id" :value="o.id">{{ o.name }}</option></select></label>
      <label class="field-stack"><span class="label-text text-sm font-semibold">ประเภทผู้ใช้รถ (สีสติกเกอร์)</span>
        <select v-model="form.type" class="select select-bordered select-sm" data-filter="type" @change="applyFilters"><option value="">ทุกประเภท</option>
          <option v-for="c in registry.filterOptions.value?.stickerCategories || []" :key="c.code" :value="c.code">{{ c.label }} · {{ c.colour }} {{ c.size }}×{{ c.size }}{{ c.active ? '' : ' (ปิดใช้งาน)' }}</option></select></label>
      <label class="field-stack"><span class="label-text text-sm font-semibold">ทะเบียน</span>
        <input v-model="form.plate" class="input input-bordered input-sm w-36" maxlength="20" placeholder="เช่น กข1234" data-filter="plate" /></label>
      <button class="btn btn-sm" type="submit">ค้นหา</button>
      <button class="btn btn-sm btn-ghost" type="button" @click="clearFilters">ล้างตัวกรอง</button>
    </form>
    <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
      <h2 id="qr-pick-title" class="text-lg font-semibold">เลือกรถ</h2>
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-neutral">เลือกแล้ว {{ selected.size }} / {{ MAX }} คัน</span>
        <button class="btn btn-sm" type="button" :disabled="!pageIds.length" @click="togglePage">{{ allOnPage ? 'ยกเลิกทั้งหน้า' : 'เลือกทั้งหน้า' }}</button>
        <button class="btn btn-sm" type="button" :disabled="allPhase === 'loading' || !registry.pagination.value.total" @click="selectAll"><span v-if="allPhase === 'loading'" class="loading loading-spinner loading-xs"></span>เลือกทั้งหมด ({{ Math.min(registry.pagination.value.total, MAX) }} คัน)</button>
        <button class="btn btn-sm btn-ghost" type="button" :disabled="!selected.size" @click="emit('update:selected', new Map())">ล้างที่เลือก</button>
        <button class="btn btn-primary btn-sm" type="button" :disabled="!selected.size || phase === 'loading'" @click="emit('prepare')"><span v-if="phase === 'loading'" class="loading loading-spinner loading-sm"></span>สร้างแผ่น QR</button>
      </div>
    </div>
    <div v-if="phase === 'error'" class="alert alert-error mb-3">ดึง QR ไม่สำเร็จ ({{ failure }})</div>
    <div v-if="registry.phase.value === 'loading' || registry.phase.value === 'idle'" class="skeleton h-40 w-full" role="status"><span class="sr-only">กำลังโหลดรายการรถ</span></div>
    <div v-else-if="registry.phase.value === 'empty'" class="alert alert-info" data-print-empty>{{ filtered ? 'ไม่มีรถที่ตรงกับตัวกรอง' : 'ยังไม่มีรถที่อนุมัติแล้ว' }}<button v-if="filtered" class="btn btn-sm ml-2" type="button" @click="clearFilters">ดูทั้งหมด</button></div>
    <div v-else-if="registry.phase.value !== 'success'" class="alert alert-warning">โหลดรายการรถไม่สำเร็จ</div>
    <template v-else>
      <DataTable :columns="columns" :rows="registry.vehicles.value" row-key="vehicleId" label="เลือกรถสำหรับพิมพ์ QR">
        <template #cell-pick="{ row }"><input class="checkbox" type="checkbox" :checked="selected.has(row.vehicleId)" :disabled="!selected.has(row.vehicleId) && selected.size >= MAX" :aria-label="`เลือก ${row.plate}`" @change="toggle(row)" /></template>
        <template #cell-province="{ row }">{{ provinceLabel(row.province) || row.province }}</template>
        <template #cell-model="{ row }">{{ [row.brand, row.model].filter(Boolean).join(' ') || '—' }}</template>
        <template #cell-color="{ row }">{{ row.colorLabel || row.color || '—' }}</template>
        <template #cell-organizationName="{ row }">{{ row.organizationName || '—' }}</template>
        <template #cell-qrPrintState="{ row }"><span v-if="row.qrPrintState === 'PRINTED'" class="badge badge-success badge-outline whitespace-nowrap">พิมพ์แล้ว {{ dateText(row.qrPrintedAt) }}</span><span v-else class="badge badge-ghost whitespace-nowrap">ยังไม่พิมพ์</span></template>
        <template #cell-stickerCategory="{ row }"><span v-if="row.sticker" class="inline-flex items-center gap-2"><span class="inline-block size-3 rounded-full" :style="{ background: row.sticker.hex }" aria-hidden="true"></span>{{ row.sticker.label }} · {{ row.sticker.colour }} {{ row.sticker.size }}×{{ row.sticker.size }}</span><span v-else class="text-warning">ยังไม่กำหนด</span></template>
      </DataTable>
      <div v-if="selected.size" class="sticky bottom-0 z-10 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-box border border-base-300 bg-base-100 p-3 shadow-lg" data-print-bar>
        <span class="font-semibold">เลือกแล้ว {{ selected.size }} คัน</span>
        <button class="btn btn-primary" type="button" :disabled="phase === 'loading'" @click="emit('prepare')"><span v-if="phase === 'loading'" class="loading loading-spinner loading-sm"></span>สร้างแผ่น QR ({{ selected.size }} คัน)</button>
      </div>
      <p v-if="allPhase === 'error'" class="mt-2 text-sm text-error">โหลดรายการทั้งหมดไม่สำเร็จ ลองอีกครั้ง</p>
      <PaginationControl class="mt-3" :page="registry.page.value" :page-size="registry.pageSize.value" :total-items="registry.pagination.value.total" :disabled="registry.phase.value === 'loading'" label="แบ่งหน้ารายการรถ" @update:page="registry.changePage" @update:page-size="registry.changePageSize" />
    </template>
  </section>
</template>
