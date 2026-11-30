<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import DataTable from '../../../components/common/DataTable.vue'
import CodeInput from './CodeInput.vue'
import { CODE_LENGTH, DEMO_PASSWORD_MIN, KIND_TEXT, STEPS, countdown, formatAllowedAt, lifecycleError } from '../../../domain/settings/system-mode.js'
import { TABLE_LABELS } from '../../../domain/settings/system-lifecycle.js'

// VC-ADR-068 B5 (U4–U7): ① check (counts, organizations kept / deleted) → ② the phrase + your password (+ the demo
// accounts' password for UC-ADMIN-06) → ③ the 6-digit code sent to the data owner's address → ④ start the job.
// Back is allowed before ④. Passwords and the code live only in this dialog and are cleared when it closes.
const props = defineProps({ open: Boolean, kind: { type: String, required: true }, repository: { type: Object, required: true } })
const emit = defineEmits(['close', 'started'])
const text = computed(() => KIND_TEXT[props.kind])
const step = ref(1)
const busy = ref(false)
const errorCode = ref('')
const plan = ref(null)
const phrase = ref('')
const password = ref('')
const demoPassword = ref('')
const demoPassword2 = ref('')
const code = ref('')
const sent = ref(null) // {expiresAt, maskedEmail}
const now = ref(Date.now())
let timer = null

const production = computed(() => plan.value?.mode === 'PRODUCTION' || props.kind === 'PRODUCTION')
const realData = computed(() => plan.value?.mode === 'PRODUCTION')
const columns = [{ key: 'table', label: 'ข้อมูล', kind: 'text' }, { key: 'count', label: 'จำนวน', kind: 'number' }]
const rows = computed(() => Object.entries(plan.value?.toDelete || {}).filter(([, n]) => n > 0).map(([t, n]) => ({ id: t, table: TABLE_LABELS[t] || t, count: n })))
const DEMO_LABELS = { organizations: 'หน่วยงาน', accounts: 'บัญชีตัวอย่าง', vehicles: 'รถ', pendingRegistrations: 'คำขอลงทะเบียนรออนุมัติ', changeRequests: 'คำขอแก้ไขรออนุมัติ', campaigns: 'แคมเปญ', photos: 'ภาพต่อคัน' }
const demoRows = computed(() => Object.entries(plan.value?.demoSet || {}).map(([k, n]) => `${DEMO_LABELS[k] || k} ${n}`))
const blocked = computed(() => plan.value && (!plan.value.allowed || plan.value.running))
const demoOk = computed(() => props.kind !== 'DEMO' || (demoPassword.value.length >= DEMO_PASSWORD_MIN && demoPassword.value === demoPassword2.value))
const step2Ok = computed(() => plan.value && phrase.value === plan.value.phrase && password.value.length > 0 && demoOk.value)
const left = computed(() => (sent.value ? countdown(sent.value.expiresAt, now.value) : ''))
const canStart = computed(() => step2Ok.value && code.value.length === CODE_LENGTH && Boolean(left.value))
const errorText = computed(() => {
  if (errorCode.value === 'LIFECYCLE_RATE_LIMIT' && plan.value?.nextAllowedAt) return `กดได้อีกครั้งเวลา ${formatAllowedAt(plan.value.nextAllowedAt, now.value)}`
  return lifecycleError(errorCode.value)
})

async function check() {
  busy.value = true; errorCode.value = ''; step.value = 1
  try { plan.value = await props.repository.preview({ kind: props.kind }) }
  catch (error) { plan.value = null; errorCode.value = error?.code || 'UNEXPECTED_ERROR' }
  finally { busy.value = false }
}
async function sendCode() {
  if (!step2Ok.value) return
  busy.value = true; errorCode.value = ''
  try {
    sent.value = await props.repository.requestCode({ kind: props.kind, planDigest: plan.value.planDigest, password: password.value })
    code.value = ''; step.value = 3
  } catch (error) { fail(error) }
  finally { busy.value = false }
}
async function start() {
  if (!canStart.value) return
  busy.value = true; errorCode.value = ''
  try {
    const { runId } = await props.repository.start({ kind: props.kind, planDigest: plan.value.planDigest, confirmation: phrase.value, code: code.value, demoPassword: demoPassword.value })
    step.value = 4; clearSecrets()
    emit('started', { runId, kind: props.kind, backup: plan.value.backup })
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
function clearSecrets() { password.value = ''; demoPassword.value = ''; demoPassword2.value = ''; code.value = ''; phrase.value = '' }
function close() { clearSecrets(); sent.value = null; emit('close') }
watch(() => props.open, (open) => { if (open) { clearSecrets(); sent.value = null; check() } }, { immediate: true })
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => { clearInterval(timer); clearSecrets() })
</script>

<template>
  <FormDialog :open="open" :title="text.title" wide @close="close">
    <ol class="steps steps-horizontal mb-5 w-full text-xs" aria-label="ขั้นตอน" data-lifecycle-steps>
      <li v-for="(name, i) in STEPS" :key="name" class="step" :class="{ 'step-primary': i < step }" :aria-current="i + 1 === step ? 'step' : undefined">{{ name }}</li>
    </ol>
    <div v-if="errorText" class="alert mb-4" :class="errorCode === 'LIFECYCLE_RATE_LIMIT' ? 'alert-warning' : 'alert-error'" role="alert" data-lifecycle-error><span>{{ errorText }}</span></div>

    <!-- ① check -->
    <section v-if="step === 1" aria-label="ตรวจสอบ" data-lifecycle-step="1">
      <div v-if="busy" class="skeleton h-40 w-full" role="status"><span class="sr-only">กำลังตรวจสอบ</span></div>
      <template v-else-if="plan">
        <div class="mb-4 rounded-box border p-4" :class="realData ? 'border-error bg-error/5' : 'border-base-300'" data-lifecycle-summary>
          <p class="font-semibold" :class="{ 'text-error': realData }">
            <template v-if="realData">ระบบใช้งานจริงอยู่ — ข้อมูลจริง {{ plan.deleteTotal.toLocaleString('th-TH') }} รายการจะหาย</template>
            <template v-else>จะลบ {{ plan.deleteTotal.toLocaleString('th-TH') }} รายการ</template>
          </p>
          <p v-if="plan.usersOnline" class="text-sm" :class="{ 'text-error': realData }" data-users-online>ผู้ใช้อื่นกำลังออนไลน์ {{ plan.usersOnline.toLocaleString('th-TH') }} คน (จะถูกออกจากระบบ)</p>
          <p v-if="plan.backup" class="text-sm">สำรองข้อมูลทั้งฐานก่อนลบ (เก็บ 90 วัน) — ถ้าสำรองไม่สำเร็จจะไม่ลบอะไรเลย</p>
          <p v-if="plan.keepAudit" class="text-sm">ประวัติการแก้ไข (audit) และบันทึกการเข้าดูเก็บไว้ตามกฎหมาย</p>
          <p v-if="demoRows.length" class="text-sm">ข้อมูลสาธิตที่จะใส่: {{ demoRows.join(' · ') }}</p>
          <p class="text-sm text-base-content/70">ภาพรถใน Google Drive ไปถังขยะ (กู้คืนได้ 30 วัน)</p>
        </div>
        <div class="grid gap-4 lg:grid-cols-2">
          <DataTable :columns="columns" :rows="rows" row-key="id" label="ข้อมูลที่จะลบ" />
          <div class="text-sm">
            <h3 class="mb-1 font-semibold text-success">หน่วยงานที่เก็บไว้ ({{ plan.keptOrganizations.length }})</h3>
            <p class="mb-3">{{ plan.keptOrganizations.join(', ') || '—' }}</p>
            <h3 class="mb-1 font-semibold text-error">หน่วยงานที่ลบ ({{ plan.deletedOrganizations.length }})</h3>
            <p>{{ plan.deletedOrganizations.join(', ') || '—' }}</p>
          </div>
        </div>
        <p v-if="plan.running" class="alert alert-warning mt-4" role="status">มีงานกำลังทำอยู่ รอให้เสร็จก่อน</p>
        <p v-else-if="!plan.allowed" class="alert alert-warning mt-4" role="status" data-next-allowed>กดได้อีกครั้งเวลา {{ formatAllowedAt(plan.nextAllowedAt, now) }}</p>
      </template>
      <div class="mt-5 flex justify-end gap-2">
        <button class="btn" type="button" :disabled="busy" @click="check">ตรวจสอบใหม่</button>
        <button class="btn btn-primary" type="button" :disabled="busy || !plan || blocked" @click="step = 2">ถัดไป</button>
      </div>
    </section>

    <!-- ② phrase + password -->
    <form v-else-if="step === 2" class="grid gap-4" aria-label="ยืนยัน" data-lifecycle-step="2" @submit.prevent="sendCode">
      <label class="field-stack"><span class="label-text font-semibold">พิมพ์ <code class="font-mono">{{ plan.phrase }}</code> เพื่อยืนยัน</span>
        <input v-model="phrase" class="input input-bordered w-full" :class="{ 'input-error': phrase && phrase !== plan.phrase }" autocomplete="off" spellcheck="false" :aria-label="`พิมพ์ ${plan.phrase} เพื่อยืนยัน`" /></label>
      <label class="field-stack"><span class="label-text font-semibold">รหัสผ่านของคุณ</span>
        <input v-model="password" class="input input-bordered w-full" type="password" autocomplete="current-password" aria-label="รหัสผ่านของคุณ" /></label>
      <template v-if="kind === 'DEMO'">
        <label class="field-stack"><span class="label-text font-semibold">รหัสผ่านของบัญชีตัวอย่างทั้ง 6 บัญชี (อย่างน้อย {{ DEMO_PASSWORD_MIN }} ตัวอักษร)</span>
          <input v-model="demoPassword" class="input input-bordered w-full" type="password" autocomplete="new-password" aria-label="รหัสผ่านของบัญชีตัวอย่าง" /></label>
        <label class="field-stack"><span class="label-text font-semibold">ยืนยันรหัสผ่านของบัญชีตัวอย่าง</span>
          <input v-model="demoPassword2" class="input input-bordered w-full" type="password" autocomplete="new-password" aria-label="ยืนยันรหัสผ่านของบัญชีตัวอย่าง" /></label>
        <p v-if="demoPassword2 && demoPassword !== demoPassword2" class="text-sm text-error">รหัสผ่านบัญชีตัวอย่างไม่ตรงกัน</p>
      </template>
      <p class="text-sm text-base-content/70">ระบบจะส่งรหัส 6 หลักไปที่ {{ plan.maskedEmail || 'อีเมลของผู้มีสิทธิ์' }} (ใช้ได้ 10 นาที)</p>
      <div class="flex justify-between gap-2">
        <button class="btn" type="button" :disabled="busy" @click="back">ย้อนกลับ</button>
        <button class="btn btn-primary" type="submit" :disabled="busy || !step2Ok"><span v-if="busy" class="loading loading-spinner loading-sm"></span>ส่งรหัสทางอีเมล</button>
      </div>
    </form>

    <!-- ③ the code → ④ start -->
    <form v-else-if="step === 3" class="grid gap-4" aria-label="รหัสจากอีเมล" data-lifecycle-step="3" @submit.prevent="start">
      <p>ส่งรหัสไปที่ <strong>{{ sent?.maskedEmail }}</strong> แล้ว
        <span v-if="left" class="badge badge-ghost" role="timer" data-code-countdown>หมดอายุใน {{ left }}</span>
        <span v-else class="badge badge-error">รหัสหมดอายุ</span></p>
      <CodeInput v-model="code" label="รหัส 6 หลักจากอีเมล" :disabled="busy" />
      <div class="flex flex-wrap justify-between gap-2">
        <div class="flex gap-2">
          <button class="btn" type="button" :disabled="busy" @click="back">ย้อนกลับ</button>
          <button class="btn btn-ghost" type="button" :disabled="busy" @click="sendCode">ส่งรหัสใหม่</button>
        </div>
        <button class="btn" :class="production ? 'btn-error' : 'btn-primary'" type="submit" :disabled="busy || !canStart" data-lifecycle-start>
          <span v-if="busy" class="loading loading-spinner loading-sm"></span>{{ text.start }}</button>
      </div>
    </form>

    <section v-else aria-label="ดำเนินการ" data-lifecycle-step="4">
      <p class="alert alert-info" role="status">เริ่มงานแล้ว ดูความคืบหน้าได้ในหน้านี้ (ปิดหน้าต่างได้)</p>
      <div class="mt-4 flex justify-end"><button class="btn" type="button" @click="close">ปิด</button></div>
    </section>
  </FormDialog>
</template>
