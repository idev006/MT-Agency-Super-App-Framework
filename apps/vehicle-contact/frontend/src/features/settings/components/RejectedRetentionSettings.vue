<script setup>
import { computed, ref, watch } from 'vue'
import { REJECTED_DAYS_MAX, REJECTED_DAYS_MIN, validRejectedDays } from '../../../domain/settings/rejected-retention.js'

// VC-ADR-065 (owner 2026-11-30 "D1 – ให้ role system_admin เป็นคนกำหนด"): how long a rejected registration / change
// request (names, phone numbers) is kept; the server deletes it when the time is up. Saving a new value recomputes the
// expiry of the requests already rejected, so the card says so before saving (mockup U3).
const props = defineProps({
  days: { type: Number, required: true },
  canManage: Boolean,
  phase: { type: String, default: 'idle' }, // idle | submitting | success | error | uncertain | forbidden
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const draft = ref(props.days)
watch(() => props.days, (d) => { draft.value = d })
const value = computed(() => Number(draft.value))
const valid = computed(() => validRejectedDays(value.value))
const dirty = computed(() => value.value !== props.days)
const busy = computed(() => props.phase === 'submitting')
function save() { if (valid.value && dirty.value && !busy.value) emit('save', value.value) }
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="rejected-settings-title" data-rejected-settings>
    <div class="card-body gap-4">
      <div>
        <h2 id="rejected-settings-title" class="card-title">เก็บคำขอที่ถูกปฏิเสธ</h2>
        <p class="text-sm text-base-content/80">ใบสมัครลงทะเบียนและคำขอแก้ไขที่ถูกปฏิเสธมีชื่อและเบอร์ของผู้ยื่น ระบบลบให้เองเมื่อครบกำหนด (รูปที่แนบไปถังขยะของ Drive)</p>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : `บันทึกไม่สำเร็จ${failureCode ? ` (${failureCode})` : ''}` }}</span></div>
      <div v-else-if="phase === 'success' && !dirty" class="alert alert-success" role="status"><span>บันทึกระยะเก็บคำขอที่ถูกปฏิเสธแล้ว</span></div>
      <label class="field-stack max-w-xs">
        <span class="label-text font-semibold">จำนวนวัน ({{ REJECTED_DAYS_MIN }}–{{ REJECTED_DAYS_MAX.toLocaleString('th-TH') }})</span>
        <input v-model="draft" class="input input-bordered" :class="valid ? '' : 'input-error'" type="number" inputmode="numeric"
          :min="REJECTED_DAYS_MIN" :max="REJECTED_DAYS_MAX" :disabled="!canManage || busy" data-rejected-days />
      </label>
      <p v-if="!valid" class="text-sm font-medium text-error" role="alert">ตั้งได้ {{ REJECTED_DAYS_MIN }} ถึง {{ REJECTED_DAYS_MAX.toLocaleString('th-TH') }} วัน</p>
      <div v-else-if="dirty" class="alert alert-warning" role="status" data-rejected-notice><span>เมื่อบันทึก คำขอที่ถูกปฏิเสธไปแล้วจะถูกคำนวณวันลบใหม่ตามค่านี้ (ถ้าเกินกำหนดแล้ว จะถูกลบภายใน 24 ชั่วโมง)</span></div>
      <div v-if="canManage" class="flex justify-end gap-2">
        <button class="btn" type="button" :disabled="!dirty || busy" @click="draft = days">ยกเลิกการแก้ไข</button>
        <button class="btn btn-primary" type="button" :disabled="!dirty || !valid || busy" data-rejected-save @click="save"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
      </div>
    </div>
  </section>
</template>
