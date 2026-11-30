<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import CodeInput from './CodeInput.vue'
import { CODE_LENGTH, countdown, lifecycleError } from '../../../domain/settings/system-mode.js'

// VC-ADR-068 B2b/B5 (brief §17): the address the confirmation codes go to — the data owner only (others see nothing).
// Change = ① your password + the new address → ② the code sent to the OLD address + ③ the code sent to the NEW one.
// Both addresses are told; the screen only ever shows masked addresses.
const props = defineProps({ repository: { type: Object, required: true } })
const current = ref(null) // {isSet, maskedEmail}
const open = ref(false)
const step = ref(1)
const busy = ref(false)
const errorCode = ref('')
const done = ref('')
const password = ref('')
const newEmail = ref('')
const oldCode = ref('')
const newCode = ref('')
const sent = ref(null)
const now = ref(Date.now())
let timer = null
const left = computed(() => (sent.value ? countdown(sent.value.expiresAt, now.value) : ''))
const canSend = computed(() => password.value.length > 0 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.value.trim()))
const canConfirm = computed(() => oldCode.value.length === CODE_LENGTH && newCode.value.length === CODE_LENGTH && Boolean(left.value))

async function load() { try { current.value = await props.repository.ownerEmail() } catch { current.value = null } }
function begin() { clear(); step.value = 1; errorCode.value = ''; done.value = ''; open.value = true }
async function send() {
  if (!canSend.value) return
  busy.value = true; errorCode.value = ''
  try { sent.value = await props.repository.requestEmailChange({ password: password.value, newEmail: newEmail.value.trim() }); password.value = ''; step.value = 2 }
  catch (error) { errorCode.value = error?.code || 'UNEXPECTED_ERROR' }
  finally { busy.value = false }
}
async function confirm() {
  if (!canConfirm.value) return
  busy.value = true; errorCode.value = ''
  try {
    const r = await props.repository.confirmEmailChange({ oldCode: oldCode.value, newCode: newCode.value })
    done.value = r.maskedEmail; open.value = false; clear(); await load()
  } catch (error) {
    errorCode.value = error?.code || 'UNEXPECTED_ERROR'; oldCode.value = ''; newCode.value = ''
    if (errorCode.value === 'LIFECYCLE_CODE_EXPIRED') step.value = 1
  } finally { busy.value = false }
}
function clear() { password.value = ''; newEmail.value = ''; oldCode.value = ''; newCode.value = ''; sent.value = null }
function close() { clear(); open.value = false }
onMounted(() => { load(); timer = setInterval(() => { now.value = Date.now() }, 1000) })
onBeforeUnmount(() => { clearInterval(timer); clear() })
</script>

<template>
  <section v-if="current" class="card card-border bg-base-100" aria-labelledby="owner-email-title" data-owner-email>
    <div class="card-body gap-4">
      <h2 id="owner-email-title" class="card-title">อีเมลรับรหัสยืนยัน</h2>
      <p class="text-base-content/70">รหัส 6 หลักสำหรับ Init สำหรับนำเสนอ / ใช้งานจริง ส่งไปที่อีเมลนี้เท่านั้น</p>
      <p class="font-mono" data-owner-email-current>{{ current.maskedEmail }}<span v-if="!current.isSet" class="badge badge-ghost ml-2 font-sans">ค่าเริ่มต้น</span></p>
      <div v-if="done" class="alert alert-success" role="status">เปลี่ยนเป็น {{ done }} แล้ว (แจ้งทั้งอีเมลเดิมและใหม่)</div>
      <div class="card-actions justify-end"><button class="btn" type="button" @click="begin">เปลี่ยนอีเมล</button></div>
    </div>
    <FormDialog :open="open" title="เปลี่ยนอีเมลรับรหัสยืนยัน" @close="close">
      <div v-if="errorCode" class="alert alert-error mb-4" role="alert"><span>{{ lifecycleError(errorCode) }}</span></div>
      <form v-if="step === 1" class="grid gap-4" @submit.prevent="send">
        <label class="field-stack"><span class="label-text font-semibold">รหัสผ่านของคุณ</span>
          <input v-model="password" class="input input-bordered w-full" type="password" autocomplete="current-password" aria-label="รหัสผ่านของคุณ" /></label>
        <label class="field-stack"><span class="label-text font-semibold">อีเมลใหม่</span>
          <input v-model="newEmail" class="input input-bordered w-full" type="email" autocomplete="email" aria-label="อีเมลใหม่" /></label>
        <p class="text-sm text-base-content/70">ระบบจะส่งรหัสไปทั้งอีเมลเดิมและอีเมลใหม่ (ใช้ได้ 10 นาที)</p>
        <div class="flex justify-end"><button class="btn btn-primary" type="submit" :disabled="busy || !canSend"><span v-if="busy" class="loading loading-spinner loading-sm"></span>ส่งรหัส</button></div>
      </form>
      <form v-else class="grid gap-4" @submit.prevent="confirm">
        <p class="text-sm">ส่งรหัสไปที่ {{ sent?.maskedOld }} และ {{ sent?.maskedNew }} แล้ว
          <span v-if="left" class="badge badge-ghost" role="timer">หมดอายุใน {{ left }}</span><span v-else class="badge badge-error">รหัสหมดอายุ</span></p>
        <CodeInput v-model="oldCode" :label="`รหัสจากอีเมลเดิม (${sent?.maskedOld || ''})`" :disabled="busy" />
        <CodeInput v-model="newCode" :label="`รหัสจากอีเมลใหม่ (${sent?.maskedNew || ''})`" :disabled="busy" />
        <div class="flex justify-between gap-2">
          <button class="btn" type="button" :disabled="busy" @click="step = 1">ย้อนกลับ</button>
          <button class="btn btn-primary" type="submit" :disabled="busy || !canConfirm"><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึกอีเมลใหม่</button>
        </div>
      </form>
    </FormDialog>
  </section>
</template>
