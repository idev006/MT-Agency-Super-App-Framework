<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import ConfirmDialog from '../../../components/common/ConfirmDialog.vue'
import { DEFAULT_MESSAGE, MESSAGE_MAX, PROBLEM_TEXT, fromBangkokInput, maintenanceError, thaiDateTime, toBangkokInput, windowProblems, windowText } from '../../../domain/settings/maintenance.js'
import { useMaintenanceStore } from '../../../stores/maintenance.js'

// VC-ADR-083 (UC-ADMIN-12, owner 2026-12-04): a SYSTEM_ADMIN closes the system for maintenance for a window (Bangkok time)
// with a message. Inside the window everyone else is kept out and sees the message; the window opens and closes by itself.
// The server checks the role and the window again, and audits each change.
const maintenance = useMaintenanceStore()
const { current, phase, failureCode } = storeToRefs(maintenance)
const draft = ref({ start: '', end: '', message: DEFAULT_MESSAGE })
function fill(m) { draft.value = m && m.state !== 'OFF' ? { start: toBangkokInput(m.startsAt), end: toBangkokInput(m.endsAt), message: m.message } : { start: '', end: '', message: draft.value.message || DEFAULT_MESSAGE } }
watch(current, fill)
onMounted(async () => fill(await maintenance.load()))
const problems = computed(() => windowProblems(draft.value))
const busy = computed(() => phase.value === 'submitting')
const asking = ref('') // '' | 'set' | 'clear'
const preview = computed(() => `${thaiDateTime(fromBangkokInput(draft.value.start))} – ${thaiDateTime(fromBangkokInput(draft.value.end))}`)
const confirmText = computed(() => (asking.value === 'set'
  ? `ช่วง ${preview.value} ผู้ใช้ทุกคนที่ไม่ใช่ผู้ดูแลระบบ (รวมหน้าลงทะเบียนของประชาชน) จะใช้งานไม่ได้ และเห็นข้อความที่กำหนด ระบบเปิดเองเมื่อถึงเวลา`
  : 'ยกเลิกช่วงปิดปรับปรุง ผู้ใช้ทุกคนกลับมาใช้งานได้ทันที'))
async function confirm() {
  if (asking.value === 'set') await maintenance.set({ startsAt: fromBangkokInput(draft.value.start), endsAt: fromBangkokInput(draft.value.end), message: draft.value.message.trim() })
  else await maintenance.clear()
  asking.value = '' // the result (saved / the reason) shows on the card
}
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="maintenance-title" data-maintenance-settings>
    <div class="card-body gap-4">
      <div>
        <h2 id="maintenance-title" class="card-title">ปิดปรับปรุงระบบ</h2>
        <p class="text-sm text-base-content/80">กำหนดช่วงวันเวลาที่ปิดระบบ (เวลาประเทศไทย) และข้อความที่ผู้ใช้จะเห็น ระหว่างช่วงนี้เฉพาะผู้ดูแลระบบ (SYSTEM_ADMIN) ใช้งานได้ ก่อนถึงช่วงปิด ทุกคนเห็นแถบแจ้งล่วงหน้า ระบบปิดและเปิดเองตามเวลา ทุกการเปลี่ยนถูกบันทึกใน audit</p>
      </div>
      <div class="alert" :class="current?.state === 'ACTIVE' ? 'alert-error' : current?.state === 'SCHEDULED' ? 'alert-info' : ''" role="status" data-maintenance-state>
        <span v-if="current?.state === 'ACTIVE'">กำลังปิดปรับปรุง ถึง {{ thaiDateTime(current.endsAt) }}</span>
        <span v-else-if="current?.state === 'SCHEDULED'">ตั้งไว้แล้ว: {{ windowText(current) }}</span>
        <span v-else>ระบบเปิดใช้งานตามปกติ (ไม่มีช่วงปิดปรับปรุง)</span>
      </div>
      <div v-if="phase === 'error'" class="alert alert-error" role="alert"><span>{{ maintenanceError(failureCode) }}</span></div>
      <div v-else-if="phase === 'success'" class="alert alert-success" role="status" data-maintenance-saved><span>บันทึกแล้ว</span></div>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="field-stack"><span class="label-text font-semibold">เริ่มปิดระบบ</span>
          <input v-model="draft.start" class="input input-bordered" :class="problems.includes('start') ? 'input-error' : ''" type="datetime-local" :disabled="busy" data-maintenance-field="start" /></label>
        <label class="field-stack"><span class="label-text font-semibold">เปิดระบบ</span>
          <input v-model="draft.end" class="input input-bordered" :class="problems.some((p) => ['end', 'order', 'past', 'length'].includes(p)) ? 'input-error' : ''" type="datetime-local" :disabled="busy" data-maintenance-field="end" /></label>
      </div>
      <label class="field-stack"><span class="label-text font-semibold">ข้อความที่ผู้ใช้เห็น (ไม่เกิน {{ MESSAGE_MAX }} ตัวอักษร)</span>
        <textarea v-model="draft.message" class="textarea textarea-bordered min-h-24 w-full" :class="problems.includes('message') ? 'textarea-error' : ''" :maxlength="MESSAGE_MAX" :disabled="busy" data-maintenance-field="message"></textarea></label>
      <ul v-if="problems.length && (draft.start || draft.end)" class="list-inside list-disc text-sm font-medium text-error" role="alert">
        <li v-for="p in problems" :key="p">{{ PROBLEM_TEXT[p] }}</li>
      </ul>
      <div class="flex flex-wrap justify-end gap-2">
        <button v-if="current && current.state !== 'OFF'" class="btn" type="button" :disabled="busy" data-maintenance-clear @click="asking = 'clear'">{{ current.state === 'ACTIVE' ? 'เปิดระบบตอนนี้' : 'ยกเลิกการปิดปรับปรุง' }}</button>
        <button class="btn btn-primary" type="button" :disabled="problems.length > 0 || busy" data-maintenance-save @click="asking = 'set'">บันทึกช่วงปิดปรับปรุง</button>
      </div>
    </div>
    <ConfirmDialog :open="Boolean(asking)" :title="asking === 'set' ? 'ตั้งช่วงปิดปรับปรุงระบบหรือไม่' : 'เปิดระบบให้ทุกคนใช้งานหรือไม่'" :message="confirmText"
      :confirm-label="asking === 'set' ? 'ตั้งช่วงปิดปรับปรุง' : 'เปิดระบบ'" :busy="busy" @cancel="asking = ''" @confirm="confirm" />
  </section>
</template>
