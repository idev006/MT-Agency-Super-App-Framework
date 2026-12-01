<script setup>
import { computed, ref, watch } from 'vue'
import { LIMIT_FIELDS, LIMIT_RANGES, validLifecycleLimits, validLimitField } from '../../../domain/settings/lifecycle-limits.js'

// VC-ADR-068 (owner 2026-12-01): the Init press limits, for the data owner only (the page shows this card only when the
// lifecycle panel found the session to be the data owner; the server checks it again). Each value has a safe range.
const props = defineProps({
  limits: { type: Object, required: true },
  phase: { type: String, default: 'idle' }, // idle | submitting | success | error | uncertain | forbidden
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const draft = ref({ ...props.limits })
watch(() => props.limits, (l) => { draft.value = { ...l } })
const values = computed(() => Object.fromEntries(LIMIT_FIELDS.map((f) => [f.key, Number(draft.value[f.key])])))
const valid = computed(() => validLifecycleLimits(values.value))
const dirty = computed(() => LIMIT_FIELDS.some((f) => values.value[f.key] !== props.limits[f.key]))
const busy = computed(() => props.phase === 'submitting')
const range = (key) => `${LIMIT_RANGES[key][0].toLocaleString('th-TH')}–${LIMIT_RANGES[key][1].toLocaleString('th-TH')}`
function save() { if (valid.value && dirty.value && !busy.value) emit('save', values.value) }
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="lifecycle-limits-title" data-lifecycle-limits>
    <div class="card-body gap-4">
      <div>
        <h2 id="lifecycle-limits-title" class="card-title">ข้อจำกัดการกด Init</h2>
        <p class="text-sm text-base-content/80">กำหนดได้เฉพาะเจ้าของข้อมูล ทุกครั้งที่กดยังต้องยืนยัน 4 ขั้นเหมือนเดิม การเปลี่ยนค่าถูกบันทึกใน audit</p>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain' || phase === 'forbidden'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : `บันทึกไม่สำเร็จ${failureCode ? ` (${failureCode})` : ''}` }}</span></div>
      <div v-else-if="phase === 'success' && !dirty" class="alert alert-success" role="status" data-lifecycle-limits-saved><span>บันทึกข้อจำกัดการกด Init แล้ว</span></div>
      <div class="grid gap-4 sm:grid-cols-2">
        <label v-for="f in LIMIT_FIELDS" :key="f.key" class="field-stack">
          <span class="label-text font-semibold">{{ f.label }} ({{ range(f.key) }} {{ f.unit }})</span>
          <input v-model="draft[f.key]" class="input input-bordered" :class="validLimitField(f.key, Number(draft[f.key])) ? '' : 'input-error'" type="number" inputmode="numeric"
            :min="LIMIT_RANGES[f.key][0]" :max="LIMIT_RANGES[f.key][1]" :disabled="busy" :data-limit="f.key" />
        </label>
      </div>
      <p v-if="!valid" class="text-sm font-medium text-error" role="alert">ค่าต้องเป็นจำนวนเต็มในช่วงที่กำหนด</p>
      <div class="flex justify-end gap-2">
        <button class="btn" type="button" :disabled="!dirty || busy" @click="draft = { ...limits }">ยกเลิกการแก้ไข</button>
        <button class="btn btn-primary" type="button" :disabled="!dirty || !valid || busy" data-lifecycle-limits-save @click="save"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
      </div>
    </div>
  </section>
</template>
