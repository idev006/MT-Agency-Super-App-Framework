<script setup>
import { computed, ref, watch } from 'vue'
import { PENDING_DAYS_MAX, PENDING_DAYS_MIN, validPendingDays } from '../../../domain/settings/data-lifecycle.js'

// VC-ADR-073 PR 1 (owner 2026-12-02 "รับทั้งหมด"): a registration request nobody reviewed does not stay forever. OFF by
// default; while OFF the nightly job only counts what it would expire (its report is the preview). Turning it ON says what
// will happen before saving.
const props = defineProps({
  value: { type: Object, required: true },        // { pendingExpireEnabled, pendingExpireDays }
  rejectedDays: { type: Number, default: 90 },     // how long an expired request is then kept (the rejected-request days)
  canManage: Boolean,
  phase: { type: String, default: 'idle' },
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const enabled = ref(props.value.pendingExpireEnabled)
const days = ref(props.value.pendingExpireDays)
watch(() => props.value, (v) => { enabled.value = v.pendingExpireEnabled; days.value = v.pendingExpireDays })
const n = computed(() => Number(days.value))
const valid = computed(() => validPendingDays(n.value))
const dirty = computed(() => enabled.value !== props.value.pendingExpireEnabled || n.value !== props.value.pendingExpireDays)
const busy = computed(() => props.phase === 'submitting')
function reset() { enabled.value = props.value.pendingExpireEnabled; days.value = props.value.pendingExpireDays }
function save() { if (valid.value && dirty.value && !busy.value) emit('save', { pendingExpireEnabled: enabled.value, pendingExpireDays: n.value }) }
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="lifecycle-settings-title" data-lifecycle-settings>
    <div class="card-body gap-4">
      <div>
        <h2 id="lifecycle-settings-title" class="card-title">คำขอที่ค้างตรวจหมดอายุ</h2>
        <p class="text-sm text-base-content/80">คำขอลงทะเบียนที่ไม่มีใครตรวจ เมื่อแคมเปญปิดรับไปแล้วเกินจำนวนวันที่ตั้ง ระบบจะเปลี่ยนเป็น «หมดอายุ» ในงานกลางคืน แล้วลบพร้อมรูปเมื่อครบระยะเก็บคำขอที่ถูกปฏิเสธ ({{ rejectedDays }} วัน) ผู้ยื่นยังตรวจสถานะได้จนกว่าจะถูกลบ</p>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : `บันทึกไม่สำเร็จ${failureCode ? ` (${failureCode})` : ''}` }}</span></div>
      <div v-else-if="phase === 'success' && !dirty" class="alert alert-success" role="status"><span>บันทึกการตั้งค่าคำขอที่ค้างตรวจแล้ว</span></div>
      <label class="flex items-center gap-3">
        <input v-model="enabled" class="toggle toggle-primary" type="checkbox" :disabled="!canManage || busy" data-lifecycle-enabled />
        <span class="font-semibold">{{ enabled ? 'เปิด: คำขอที่ค้างตรวจหมดอายุเอง' : 'ปิดอยู่ (คำขอที่ค้างตรวจอยู่ในคิวจนกว่าจะมีคนตรวจ)' }}</span>
      </label>
      <label class="field-stack max-w-xs">
        <span class="label-text font-semibold">หมดอายุเมื่อแคมเปญปิดรับเกิน (วัน, {{ PENDING_DAYS_MIN }}–{{ PENDING_DAYS_MAX }})</span>
        <input v-model="days" class="input input-bordered" :class="valid ? '' : 'input-error'" type="number" inputmode="numeric"
          :min="PENDING_DAYS_MIN" :max="PENDING_DAYS_MAX" :disabled="!canManage || busy" data-lifecycle-days />
      </label>
      <p v-if="!valid" class="text-sm font-medium text-error" role="alert">ตั้งได้ {{ PENDING_DAYS_MIN }} ถึง {{ PENDING_DAYS_MAX }} วัน</p>
      <div v-else-if="dirty && enabled && !value.pendingExpireEnabled" class="alert alert-warning" role="status" data-lifecycle-notice>
        <span>เมื่อบันทึก งานกลางคืนครั้งถัดไปจะเปลี่ยนคำขอที่รอตรวจของแคมเปญที่ปิดรับเกิน {{ n }} วันเป็น «หมดอายุ» ทันที — ตรวจตัวเลขในรายงานงานกลางคืน (pending-expiry: due) ก่อนเปิด</span>
      </div>
      <div v-if="canManage" class="flex justify-end gap-2">
        <button class="btn" type="button" :disabled="!dirty || busy" @click="reset">ยกเลิกการแก้ไข</button>
        <button class="btn btn-primary" type="button" :disabled="!dirty || !valid || busy" data-lifecycle-save @click="save"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
      </div>
    </div>
  </section>
</template>
