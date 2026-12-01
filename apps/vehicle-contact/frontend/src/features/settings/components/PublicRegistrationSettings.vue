<script setup>
import { computed, ref, watch } from 'vue'
import { NOTICE_MAX, PUBLIC_RANGES, publicProblems } from '../../../domain/settings/public-registration.js'

// VC-ADR-071: a system admin opens or closes the public registration path, sets the limits per network (IP) and the notice
// the submitter must accept. A campaign also has to be marked "เปิดให้ประชาชนยื่นคำขอเอง". The server checks again and audits.
const props = defineProps({
  value: { type: Object, required: true },
  canManage: Boolean,
  phase: { type: String, default: 'idle' },
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const draft = ref({ ...props.value })
watch(() => props.value, (v) => { draft.value = { ...v } })
const values = computed(() => ({ enabled: Boolean(draft.value.enabled), perIpPerHour: Number(draft.value.perIpPerHour), perIpPerDay: Number(draft.value.perIpPerDay), noticeText: String(draft.value.noticeText || '') }))
const problems = computed(() => publicProblems(values.value))
const dirty = computed(() => Object.keys(values.value).some((k) => values.value[k] !== props.value[k]))
const busy = computed(() => props.phase === 'submitting')
function save() { if (!problems.value.length && dirty.value && !busy.value) emit('save', { ...values.value, noticeText: values.value.noticeText.trim() }) }
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="public-registration-title" data-public-registration-settings>
    <div class="card-body gap-4">
      <div>
        <h2 id="public-registration-title" class="card-title">การยื่นคำขอโดยประชาชน</h2>
        <p class="text-sm text-base-content/80">เปิดให้เจ้าของรถที่ไม่มีบัญชียื่นคำขอเองผ่านลิงก์หรือ QR ของแคมเปญที่เลือก "เปิดให้ประชาชนยื่นคำขอเอง" ทุกคำขอยังต้องผ่านผู้ตรวจก่อนเป็นรถในระบบ การเปลี่ยนค่าถูกบันทึกใน audit</p>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain' || phase === 'forbidden'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : `บันทึกไม่สำเร็จ${failureCode ? ` (${failureCode})` : ''}` }}</span></div>
      <div v-else-if="phase === 'success' && !dirty" class="alert alert-success" role="status" data-public-registration-saved><span>บันทึกการยื่นคำขอโดยประชาชนแล้ว</span></div>
      <label class="flex min-h-11 cursor-pointer items-center gap-3"><input v-model="draft.enabled" type="checkbox" class="toggle toggle-primary" :disabled="!canManage || busy" data-public-enabled /><span class="font-semibold">{{ values.enabled ? 'เปิดรับคำขอจากประชาชน' : 'ปิดอยู่ (รับเฉพาะเจ้าหน้าที่กรอกแทน)' }}</span></label>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="field-stack"><span class="label-text font-semibold">ส่งคำขอได้ต่อเครือข่าย (IP) ต่อชั่วโมง ({{ PUBLIC_RANGES.perIpPerHour[0] }}–{{ PUBLIC_RANGES.perIpPerHour[1] }})</span>
          <input v-model.number="draft.perIpPerHour" class="input input-bordered" :class="problems.includes('perIpPerHour') ? 'input-error' : ''" type="number" inputmode="numeric" :disabled="!canManage || busy" data-public-field="perIpPerHour" /></label>
        <label class="field-stack"><span class="label-text font-semibold">ส่งคำขอได้ต่อเครือข่าย (IP) ต่อวัน ({{ PUBLIC_RANGES.perIpPerDay[0] }}–{{ PUBLIC_RANGES.perIpPerDay[1].toLocaleString('th-TH') }})</span>
          <input v-model.number="draft.perIpPerDay" class="input input-bordered" :class="problems.includes('perIpPerDay') ? 'input-error' : ''" type="number" inputmode="numeric" :disabled="!canManage || busy" data-public-field="perIpPerDay" /></label>
      </div>
      <p class="text-xs text-base-content/70">อัปโหลดรูปได้ 6 เท่าของจำนวนนี้ ระบบไม่เก็บ IP โดยตรง เก็บเป็นรหัสแฮชและลบอัตโนมัติใน 2 วัน</p>
      <label class="field-stack"><span class="label-text font-semibold">ข้อความแจ้งผู้ยื่น (ต้องกดยอมรับก่อนส่ง ไม่เกิน {{ NOTICE_MAX }} ตัวอักษร)</span>
        <textarea v-model="draft.noticeText" class="textarea textarea-bordered min-h-24 w-full" :class="problems.includes('noticeText') ? 'textarea-error' : ''" :maxlength="NOTICE_MAX" :disabled="!canManage || busy" data-public-field="noticeText"></textarea>
        <span class="label-text-alt">ข้อความชั่วคราว ฝ่ายกฎหมายจะทบทวนก่อนใช้งานจริง</span></label>
      <p v-if="problems.length" class="text-sm font-medium text-error" role="alert">มีช่องที่ค่าไม่ถูกต้อง (จำนวนต่อวันต้องไม่น้อยกว่าต่อชั่วโมง)</p>
      <div v-if="canManage" class="flex justify-end gap-2">
        <button class="btn" type="button" :disabled="!dirty || busy" @click="draft = { ...value }">ยกเลิกการแก้ไข</button>
        <button class="btn btn-primary" type="button" :disabled="!dirty || problems.length > 0 || busy" data-public-save @click="save"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
      </div>
    </div>
  </section>
</template>
