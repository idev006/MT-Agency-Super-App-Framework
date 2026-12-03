<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import CodeInput from './CodeInput.vue'
import { CODE_LENGTH, KIND_TEXT, STEPS, countdown, formatAllowedAt, lifecycleError } from '../../../domain/settings/system-mode.js'
import { RESTORE_COLUMNS, restoreRows } from '../../../domain/settings/restore-all.js'
import { BACKUP_ERRORS, backupDateText } from '../../../domain/settings/backup-review.js'

// VC-ADR-078 PR 5 (UC-ADMIN-10): the whole system back to one backup set — the 4 steps of the Init dialog:
// ① the plan per table (rows that come back / are overwritten / are DELETED / stay as now) → ② the phrase + your password
// → ③ the 6-digit code sent to the data owner's address → ④ the job (it backs up the data as it is first). Passwords and
// the code live only in this dialog and are cleared when it closes.
const props = defineProps({ open: Boolean, setId: { type: String, required: true }, repository: { type: Object, required: true } })
const emit = defineEmits(['close', 'started'])
const text = KIND_TEXT.RESTORE
const step = ref(1)
const busy = ref(false)
const errorCode = ref('')
const plan = ref(null)
const phrase = ref('')
const password = ref('')
const code = ref('')
const sent = ref(null)
const now = ref(Date.now())
let timer = null

const rows = computed(() => restoreRows(plan.value))
const blocked = computed(() => plan.value && (!plan.value.allowed || plan.value.running))
const step2Ok = computed(() => plan.value && phrase.value === plan.value.phrase && password.value.length > 0)
const left = computed(() => (sent.value ? countdown(sent.value.expiresAt, now.value) : ''))
const canStart = computed(() => step2Ok.value && code.value.length === CODE_LENGTH && Boolean(left.value))
const n = (v) => v.toLocaleString('th-TH')
const errorText = computed(() => {
  if (errorCode.value === 'LIFECYCLE_RATE_LIMIT' && plan.value?.nextAllowedAt) return `กดได้อีกครั้งเวลา ${formatAllowedAt(plan.value.nextAllowedAt, now.value)}`
  return BACKUP_ERRORS[errorCode.value] || lifecycleError(errorCode.value)
})

async function check() {
  busy.value = true; errorCode.value = ''; step.value = 1
  try { plan.value = await props.repository.restoreAllPreview({ setId: props.setId }) }
  catch (error) { plan.value = null; errorCode.value = error?.code || 'UNEXPECTED_ERROR' }
  finally { busy.value = false }
}
async function sendCode() {
  if (!step2Ok.value) return
  busy.value = true; errorCode.value = ''
  try {
    sent.value = await props.repository.requestCode({ kind: 'RESTORE', setId: props.setId, planDigest: plan.value.planDigest, password: password.value })
    code.value = ''; step.value = 3
  } catch (error) { fail(error) }
  finally { busy.value = false }
}
async function start() {
  if (!canStart.value) return
  busy.value = true; errorCode.value = ''
  try {
    const { runId } = await props.repository.start({ kind: 'RESTORE', setId: props.setId, planDigest: plan.value.planDigest, confirmation: phrase.value, code: code.value })
    step.value = 4; clearSecrets()
    emit('started', { runId, kind: 'RESTORE', backup: true })
  } catch (error) { fail(error) }
  finally { busy.value = false }
}
function fail(error) {
  errorCode.value = error?.code || 'UNEXPECTED_ERROR'
  if (errorCode.value === 'LIFECYCLE_PLAN_STALE') { plan.value = null; check() }
  if (errorCode.value === 'LIFECYCLE_CODE_EXPIRED' || errorCode.value === 'LIFECYCLE_CODE_INVALID') code.value = ''
  if (errorCode.value === 'INVALID_CREDENTIALS') { password.value = ''; step.value = 2 }
}
function back() { errorCode.value = ''; step.value = Math.max(1, step.value - 1) }
function clearSecrets() { password.value = ''; code.value = ''; phrase.value = '' }
function close() { clearSecrets(); sent.value = null; emit('close') }
watch(() => props.open, (open) => { if (open) { clearSecrets(); sent.value = null; check() } }, { immediate: true })
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => { clearInterval(timer); clearSecrets() })
</script>

<template>
  <FormDialog :open="open" :title="`${text.title} — ชุด ${backupDateText(setId)}`" wide @close="close">
    <ol class="steps steps-horizontal mb-5 w-full text-xs" aria-label="ขั้นตอน">
      <li v-for="(name, i) in STEPS" :key="name" class="step" :class="{ 'step-primary': i < step }" :aria-current="i + 1 === step ? 'step' : undefined">{{ name }}</li>
    </ol>
    <div v-if="errorText" class="alert mb-4" :class="errorCode === 'LIFECYCLE_RATE_LIMIT' ? 'alert-warning' : 'alert-error'" role="alert"><span>{{ errorText }}</span></div>

    <section v-if="step === 1" aria-label="ตรวจสอบ">
      <div v-if="busy" class="skeleton h-40 w-full" role="status"><span class="sr-only">กำลังตรวจไฟล์ทุกตารางของชุดนี้</span></div>
      <template v-else-if="plan">
        <div class="mb-4 rounded-box border border-error bg-error/5 p-4" data-restore-summary>
          <p class="font-semibold text-error">ข้อมูลทั้งระบบจะกลับเป็นตามชุด {{ backupDateText(plan.setId) }}: กลับมา {{ n(plan.createTotal) }} · เขียนทับ {{ n(plan.replaceTotal) }} · ลบ {{ n(plan.deleteTotal) }} แถว</p>
          <p class="text-sm">ก่อนเขียน ระบบสำรองข้อมูลตอนนี้เป็นชุด "ก่อนกู้" ใน Drive ก่อนเสมอ — กู้ชุดนั้นเพื่อย้อนกลับได้ · ถ้าสำรองไม่สำเร็จจะไม่เขียนอะไรเลย</p>
          <p class="text-sm">คงไว้ตามตอนนี้: บัญชีของคุณ (ผู้ใช้ บทบาท สิทธิ์) และค่าตั้งของงานนี้ · ประวัติการแก้ไข / บันทึกการเข้าดูไม่ถูกแตะ · ไฟล์รูปใน Drive ไม่ได้กู้</p>
          <p v-if="plan.usersOnline" class="text-sm text-error" data-users-online>ผู้ใช้อื่นกำลังออนไลน์ {{ n(plan.usersOnline) }} คน (จะถูกออกจากระบบ)</p>
          <p v-if="plan.notInSet.length" class="text-sm">ตารางที่ไม่มีในชุดนี้ (คงไว้ตามตอนนี้): {{ plan.notInSet.join(', ') }}</p>
        </div>
        <div class="p6-table-wrap" tabindex="0" role="region" aria-label="แผนกู้รายตาราง (เลื่อนได้)">
          <table class="p6-table" aria-label="แผนกู้รายตาราง">
            <thead><tr><th v-for="c in RESTORE_COLUMNS" :key="c.key" :class="c.kind === 'number' ? 'p6-col-number' : ''" scope="col">{{ c.label }}</th></tr></thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id">
                <td v-for="c in RESTORE_COLUMNS" :key="c.key" :class="c.kind === 'number' ? 'p6-col-number' : ''">
                  <code v-if="c.key === 'table'">{{ r.table }}</code><template v-else>{{ n(r[c.key]) }}</template></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="plan.running" class="alert alert-warning mt-4" role="status">มีงานกำลังทำอยู่ รอให้เสร็จก่อน</p>
        <p v-else-if="!plan.allowed" class="alert alert-warning mt-4" role="status">กดได้อีกครั้งเวลา {{ formatAllowedAt(plan.nextAllowedAt, now) }}</p>
      </template>
      <div class="mt-5 flex justify-end gap-2">
        <button class="btn" type="button" :disabled="busy" @click="check">ตรวจสอบใหม่</button>
        <button class="btn btn-primary" type="button" :disabled="busy || !plan || blocked" @click="step = 2">ถัดไป</button>
      </div>
    </section>

    <form v-else-if="step === 2" class="grid gap-4" aria-label="ยืนยัน" @submit.prevent="sendCode">
      <label class="field-stack"><span class="label-text font-semibold">พิมพ์ <code class="font-mono">{{ plan.phrase }}</code> เพื่อยืนยัน</span>
        <input v-model="phrase" class="input input-bordered w-full" :class="{ 'input-error': phrase && phrase !== plan.phrase }" autocomplete="off" spellcheck="false" :aria-label="`พิมพ์ ${plan.phrase} เพื่อยืนยัน`" /></label>
      <label class="field-stack"><span class="label-text font-semibold">รหัสผ่านของคุณ</span>
        <input v-model="password" class="input input-bordered w-full" type="password" autocomplete="current-password" aria-label="รหัสผ่านของคุณ" /></label>
      <p class="text-sm text-base-content/70">ระบบจะส่งรหัส 6 หลักไปที่ {{ plan.maskedEmail || 'อีเมลของผู้มีสิทธิ์' }} (ใช้ได้ 10 นาที)</p>
      <div class="flex justify-between gap-2">
        <button class="btn" type="button" :disabled="busy" @click="back">ย้อนกลับ</button>
        <button class="btn btn-primary" type="submit" :disabled="busy || !step2Ok"><span v-if="busy" class="loading loading-spinner loading-sm"></span>ส่งรหัสทางอีเมล</button>
      </div>
    </form>

    <form v-else-if="step === 3" class="grid gap-4" aria-label="รหัสจากอีเมล" @submit.prevent="start">
      <p>ส่งรหัสไปที่ <strong>{{ sent?.maskedEmail }}</strong> แล้ว
        <span v-if="left" class="badge badge-ghost" role="timer">หมดอายุใน {{ left }}</span>
        <span v-else class="badge badge-error">รหัสหมดอายุ</span></p>
      <CodeInput v-model="code" label="รหัส 6 หลักจากอีเมล" :disabled="busy" />
      <div class="flex flex-wrap justify-between gap-2">
        <div class="flex gap-2">
          <button class="btn" type="button" :disabled="busy" @click="back">ย้อนกลับ</button>
          <button class="btn btn-ghost" type="button" :disabled="busy" @click="sendCode">ส่งรหัสใหม่</button>
        </div>
        <button class="btn btn-error" type="submit" :disabled="busy || !canStart"><span v-if="busy" class="loading loading-spinner loading-sm"></span>{{ text.start }}</button>
      </div>
    </form>

    <section v-else aria-label="ดำเนินการ">
      <p class="alert alert-info" role="status">เริ่มงานแล้ว ดูความคืบหน้าได้ที่การ์ดด้านบนของแท็บนี้ (ปิดหน้าต่างได้)</p>
      <div class="mt-4 flex justify-end"><button class="btn" type="button" @click="close">ปิด</button></div>
    </section>
  </FormDialog>
</template>
