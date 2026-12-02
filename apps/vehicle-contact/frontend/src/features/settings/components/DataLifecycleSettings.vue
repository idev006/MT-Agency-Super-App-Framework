<script setup>
import { computed, ref, watch } from 'vue'
import { PENDING_DAYS_MAX, PENDING_DAYS_MIN, TRIM_DAYS_MAX, TRIM_DAYS_MIN, validPendingDays, validTrimDays } from '../../../domain/settings/data-lifecycle.js'

// VC-ADR-073 (owner 2026-12-02 "รับทั้งหมด"): PR 1 pending requests expire; PR 2 approved requests drop the applicant's
// personal data. Both OFF by default; while OFF the nightly job only counts (its report is the preview). Turning one on says
// what will happen before saving.
const props = defineProps({
  value: { type: Object, required: true },        // { pendingExpireEnabled, pendingExpireDays, approvedTrimEnabled, approvedTrimDays }
  rejectedDays: { type: Number, default: 90 },     // how long an expired request is then kept (the rejected-request days)
  canManage: Boolean,
  phase: { type: String, default: 'idle' },
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const enabled = ref(props.value.pendingExpireEnabled)
const days = ref(props.value.pendingExpireDays)
const trimEnabled = ref(props.value.approvedTrimEnabled)
const trimDays = ref(props.value.approvedTrimDays)
const deleteEnabled = ref(props.value.cancelledDeleteEnabled === true)
function reset() { enabled.value = props.value.pendingExpireEnabled; days.value = props.value.pendingExpireDays; trimEnabled.value = props.value.approvedTrimEnabled; trimDays.value = props.value.approvedTrimDays; deleteEnabled.value = props.value.cancelledDeleteEnabled === true }
watch(() => props.value, reset)
const n = computed(() => Number(days.value))
const t = computed(() => Number(trimDays.value))
const valid = computed(() => validPendingDays(n.value) && validTrimDays(t.value))
const dirty = computed(() => enabled.value !== props.value.pendingExpireEnabled || n.value !== props.value.pendingExpireDays
  || trimEnabled.value !== props.value.approvedTrimEnabled || t.value !== props.value.approvedTrimDays || deleteEnabled.value !== (props.value.cancelledDeleteEnabled === true))
const busy = computed(() => props.phase === 'submitting')
function save() {
  if (valid.value && dirty.value && !busy.value) emit('save', { pendingExpireEnabled: enabled.value, pendingExpireDays: n.value, approvedTrimEnabled: trimEnabled.value, approvedTrimDays: t.value, cancelledDeleteEnabled: deleteEnabled.value })
}
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="lifecycle-settings-title" data-lifecycle-settings>
    <div class="card-body gap-4">
      <div>
        <h2 id="lifecycle-settings-title" class="card-title">วงจรชีวิตของคำขอลงทะเบียน</h2>
        <p class="text-sm text-base-content/80">งานกลางคืนจัดการคำขอที่ค้างตรวจและคำขอที่อนุมัติแล้ว ขณะปิดอยู่ระบบแค่นับจำนวน (ดูในรายงานงานกลางคืน) ไม่แก้ข้อมูล</p>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : `บันทึกไม่สำเร็จ${failureCode ? ` (${failureCode})` : ''}` }}</span></div>
      <div v-else-if="phase === 'success' && !dirty" class="alert alert-success" role="status"><span>บันทึกการตั้งค่าวงจรชีวิตของคำขอแล้ว</span></div>

      <fieldset class="flex flex-col gap-3 rounded-box border border-base-300 p-3" data-lifecycle-pending>
        <legend class="px-1 font-semibold">คำขอที่ค้างตรวจหมดอายุ</legend>
        <p class="text-sm text-base-content/80">คำขอที่ไม่มีใครตรวจ เมื่อแคมเปญปิดรับเกินจำนวนวันที่ตั้ง จะเป็น «หมดอายุ» แล้วลบพร้อมรูปเมื่อครบระยะเก็บคำขอที่ถูกปฏิเสธ ({{ rejectedDays }} วัน) ผู้ยื่นยังตรวจสถานะได้จนกว่าจะถูกลบ</p>
        <label class="flex items-center gap-3">
          <input v-model="enabled" class="toggle toggle-primary" type="checkbox" :disabled="!canManage || busy" data-lifecycle-enabled />
          <span class="font-semibold">{{ enabled ? 'เปิด: คำขอที่ค้างตรวจหมดอายุเอง' : 'ปิดอยู่ (คำขอที่ค้างตรวจอยู่ในคิวจนกว่าจะมีคนตรวจ)' }}</span>
        </label>
        <label class="field-stack max-w-xs">
          <span class="label-text font-semibold">หมดอายุเมื่อแคมเปญปิดรับเกิน (วัน, {{ PENDING_DAYS_MIN }}–{{ PENDING_DAYS_MAX }})</span>
          <input v-model="days" class="input input-bordered" :class="validPendingDays(n) ? '' : 'input-error'" type="number" inputmode="numeric"
            :min="PENDING_DAYS_MIN" :max="PENDING_DAYS_MAX" :disabled="!canManage || busy" data-lifecycle-days />
        </label>
        <p v-if="!validPendingDays(n)" class="text-sm font-medium text-error" role="alert">ตั้งได้ {{ PENDING_DAYS_MIN }} ถึง {{ PENDING_DAYS_MAX }} วัน</p>
        <div v-else-if="enabled && !value.pendingExpireEnabled" class="alert alert-warning" role="status" data-lifecycle-notice>
          <span>เมื่อบันทึก งานกลางคืนครั้งถัดไปจะเปลี่ยนคำขอที่รอตรวจของแคมเปญที่ปิดรับเกิน {{ n }} วันเป็น «หมดอายุ» ทันที — ตรวจตัวเลขในรายงานงานกลางคืน (pending-expiry: due) ก่อนเปิด</span>
        </div>
      </fieldset>

      <fieldset class="flex flex-col gap-3 rounded-box border border-base-300 p-3" data-lifecycle-trim>
        <legend class="px-1 font-semibold">ตัดข้อมูลส่วนบุคคลของคำขอที่อนุมัติแล้ว</legend>
        <p class="text-sm text-base-content/80">เมื่ออนุมัติแล้ว ข้อมูลรถและผู้ประสานงานย้ายไปอยู่ในทะเบียนยานพาหนะแล้ว ใบคำขอเดิมจะเหลือเพียงหลักฐาน (ผู้อนุมัติ เวลา รายการรูป ประเภทผู้ใช้รถ และเบอร์ 4 ตัวท้ายให้ผู้ยื่นตรวจสถานะได้)</p>
        <label class="flex items-center gap-3">
          <input v-model="trimEnabled" class="toggle toggle-primary" type="checkbox" :disabled="!canManage || busy" data-lifecycle-trim-enabled />
          <span class="font-semibold">{{ trimEnabled ? 'เปิด: ตัดข้อมูลส่วนบุคคลเมื่อครบกำหนด' : 'ปิดอยู่ (เก็บใบคำขอเต็มไว้)' }}</span>
        </label>
        <label class="field-stack max-w-xs">
          <span class="label-text font-semibold">ตัดเมื่ออนุมัติแล้วเกิน (วัน, {{ TRIM_DAYS_MIN }}–{{ TRIM_DAYS_MAX }})</span>
          <input v-model="trimDays" class="input input-bordered" :class="validTrimDays(t) ? '' : 'input-error'" type="number" inputmode="numeric"
            :min="TRIM_DAYS_MIN" :max="TRIM_DAYS_MAX" :disabled="!canManage || busy" data-lifecycle-trim-days />
        </label>
        <p v-if="!validTrimDays(t)" class="text-sm font-medium text-error" role="alert">ตั้งได้ {{ TRIM_DAYS_MIN }} ถึง {{ TRIM_DAYS_MAX }} วัน</p>
        <div v-else-if="trimEnabled && !value.approvedTrimEnabled" class="alert alert-warning" role="status" data-lifecycle-trim-notice>
          <span>เมื่อบันทึก งานกลางคืนครั้งถัดไปจะตัดชื่อ เบอร์เต็ม ทะเบียน และรายละเอียดรถออกจากใบคำขอที่อนุมัติเกิน {{ t }} วัน — ย้อนกลับไม่ได้ ตรวจตัวเลขในรายงาน (approved-trim: due) ก่อนเปิด</span>
        </div>
      </fieldset>

      <fieldset class="flex flex-col gap-3 rounded-box border border-base-300 p-3" data-lifecycle-delete>
        <legend class="px-1 font-semibold">ลบรถที่ยกเลิกแล้ว (ตามที่อนุมัติ)</legend>
        <p class="text-sm text-base-content/80">รถที่ยกเลิกจะถึงกำหนดลบเมื่อครบ «ระยะเวลาเก็บข้อมูล» ต้องมีผู้อนุมัติแต่ละคันที่หน้า «การเก็บรักษาข้อมูล» ก่อน เมื่อเปิด งานกลางคืนจะลบเฉพาะคันที่อนุมัติแล้ว ครบกำหนด และไม่ถูกระงับ (ไม่เกิน 20 คันต่อคืน) ประวัติการเปลี่ยนแปลงและการค้นหายังเก็บไว้</p>
        <label class="flex items-center gap-3">
          <input v-model="deleteEnabled" class="toggle toggle-error" type="checkbox" :disabled="!canManage || busy" data-lifecycle-delete-enabled />
          <span class="font-semibold">{{ deleteEnabled ? 'เปิด: ลบรถที่อนุมัติการลบแล้ว' : 'ปิดอยู่ (ไม่มีการลบ แม้อนุมัติแล้ว)' }}</span>
        </label>
        <div v-if="deleteEnabled && value.cancelledDeleteEnabled !== true" class="alert alert-error" role="status" data-lifecycle-delete-notice>
          <span>เมื่อบันทึก งานกลางคืนครั้งถัดไปจะ<strong>ลบถาวร</strong>รถ ผู้ประสานงาน QR และใบคำขอของคันที่อนุมัติการลบแล้ว (รูปไปถังขยะของ Drive 30 วัน) — ตรวจตัวเลขในรายงาน (cancelled-vehicle-delete: executable) ก่อนเปิด</span>
        </div>
      </fieldset>

      <div v-if="canManage" class="flex justify-end gap-2">
        <button class="btn" type="button" :disabled="!dirty || busy" @click="reset">ยกเลิกการแก้ไข</button>
        <button class="btn btn-primary" type="button" :disabled="!dirty || !valid || busy" data-lifecycle-save @click="save"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
      </div>
    </div>
  </section>
</template>
