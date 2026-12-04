<script setup>
// VC-ADR-087 PR 2: several vehicles match what was typed — plate · province · make · colour only (no contacts, the same
// facts the vehicle register shows); tapping one runs the plate lookup for it (audited like any plate lookup).
import { computed } from 'vue'
import { provinceLabel } from '../../../domain/reference/provinces.js'

const props = defineProps({ candidates: { type: Array, default: () => [] }, total: { type: Number, default: 0 }, truncated: { type: Boolean, default: false } })
const emit = defineEmits(['choose'])
const rows = computed(() => props.candidates.map((c) => ({
  ...c,
  provinceText: provinceLabel(c.province) || `รหัส ${c.province}`,
  details: [c.vehicleTypeLabel || c.vehicleType, [c.brand, c.model].filter(Boolean).join(' '), c.colorLabel || c.color].filter(Boolean).join(' · '),
})))
</script>

<template>
  <section class="space-y-3" aria-labelledby="candidate-title" data-candidates>
    <div class="alert items-start shadow-none" :class="truncated ? 'alert-warning' : 'alert-info'">
      <div>
        <h2 id="candidate-title" class="font-medium">พบ {{ total.toLocaleString('th-TH') }} คัน{{ truncated ? ` — แสดง ${rows.length} คันแรก` : '' }}</h2>
        <p class="mt-1">{{ truncated ? 'พิมพ์เพิ่มให้แคบลง เช่น เลขทะเบียนหรือจังหวัด' : 'แตะคันที่ใช่เพื่อดูผู้ติดต่อ' }}</p>
      </div>
    </div>
    <ul class="list rounded-box border border-base-300 bg-base-100">
      <li v-for="row in rows" :key="row.vehicleId" class="list-row p-0">
        <button class="flex w-full flex-col items-start gap-1 p-4 text-left hover:bg-base-200 focus-visible:bg-base-200" type="button" @click="emit('choose', { plate: row.plate, province: row.province })">
          <span class="text-xl font-bold">{{ row.plate }} <span class="text-base font-medium">{{ row.provinceText }}</span></span>
          <span v-if="row.details" class="text-sm text-base-content/80">{{ row.details }}</span>
        </button>
      </li>
    </ul>
  </section>
</template>
