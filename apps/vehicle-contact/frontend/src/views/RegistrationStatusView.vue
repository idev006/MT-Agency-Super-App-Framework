<script setup>
import { computed, inject, ref } from 'vue'
import { useRoute } from 'vue-router'
import { publicRegistrationRepositoryKey } from '../application/registrations/registration-intake-port.js'

// VC-ADR-071 PR 3 (UC-REG-04): the submitter (no account) checks his request with the receipt + the last 4 digits of the
// phone he gave. The answer is the status only. Every miss reads the same ("ไม่พบ") — the server gives no hint which part was wrong.
const repository = inject(publicRegistrationRepositoryKey)
const route = useRoute()
const receipt = ref(typeof route.query.r === 'string' ? route.query.r.toUpperCase() : '')
const last4 = ref('')
const phase = ref('idle') // idle | checking | done | error
const result = ref(null)
const failure = ref('')
const RECEIPT = /^P6-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/
const valid = computed(() => RECEIPT.test(receipt.value.trim().toUpperCase()) && /^\d{4}$/.test(last4.value.trim()))
const STATUS_TEXT = Object.freeze({ PENDING: ['รอเจ้าหน้าที่ตรวจสอบ', 'badge-info'], APPROVED: ['อนุมัติแล้ว', 'badge-success'], REJECTED: ['ไม่อนุมัติ', 'badge-error'], EXPIRED: ['หมดอายุ (ไม่ได้รับการตรวจ)', 'badge-warning'] })
const REASON_TEXT = Object.freeze({ PHOTO_UNCLEAR: 'ภาพไม่ชัดหรือไม่ครบ', PLATE_MISMATCH: 'ทะเบียนในภาพไม่ตรงกับที่กรอก', INCOMPLETE: 'ข้อมูลไม่ครบ', DUPLICATE: 'มีการลงทะเบียนรถคันนี้แล้ว', NOT_ELIGIBLE: 'ไม่อยู่ในเกณฑ์', OTHER: 'เหตุผลอื่น (ติดต่อเจ้าหน้าที่)' })
const ERROR_TEXT = Object.freeze({ RECEIPT_NOT_FOUND: 'ไม่พบคำขอตามเลขรับและเบอร์โทรที่กรอก ตรวจสอบอีกครั้ง (คำขอที่ไม่อนุมัติจะถูกลบเมื่อครบกำหนด)', RATE_LIMITED: 'ตรวจสอบถี่เกินไปจากเครือข่ายนี้ กรุณาลองใหม่ภายหลัง' })
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }) : '')
async function check() {
  if (!valid.value || phase.value === 'checking') return
  phase.value = 'checking'; failure.value = ''; result.value = null
  try { result.value = await repository.checkStatus({ receiptCode: receipt.value.trim().toUpperCase(), phoneLast4: last4.value.trim() }); phase.value = 'done' }
  catch (error) { failure.value = ERROR_TEXT[error?.code] || `ตรวจสอบไม่สำเร็จ (${error?.code || 'ERROR'})`; phase.value = 'error' }
}
</script>

<template>
  <main class="min-h-dvh bg-base-200 px-3 py-6 sm:px-6" data-registration-status>
    <section class="card card-border mx-auto max-w-lg bg-base-100" aria-labelledby="status-title">
      <form class="card-body gap-4" @submit.prevent="check">
        <p class="text-sm font-semibold text-base-content/80">ตำรวจภูธรภาค 6</p>
        <h1 id="status-title" class="card-title text-2xl">ตรวจสถานะคำขอลงทะเบียน</h1>
        <label class="field-stack"><span class="label-text font-semibold">เลขรับคำขอ</span>
          <input v-model="receipt" class="input input-bordered w-full font-mono uppercase" maxlength="10" placeholder="P6-XXXX-XX" autocomplete="off" required data-status-receipt /></label>
        <label class="field-stack"><span class="label-text font-semibold">เบอร์โทร 4 ตัวท้าย (เบอร์ที่กรอกในคำขอ)</span>
          <input v-model="last4" class="input input-bordered w-full" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="off" required data-status-last4 /></label>
        <button class="btn btn-primary min-h-11" type="submit" :disabled="!valid || phase === 'checking'"><span v-if="phase === 'checking'" class="loading loading-spinner loading-sm"></span>ตรวจสถานะ</button>
        <div v-if="phase === 'error'" class="alert alert-error" role="alert"><span>{{ failure }}</span></div>
        <div v-else-if="phase === 'done' && result" class="rounded-box border border-base-300 p-4" role="status" data-status-result>
          <p class="font-mono text-lg font-bold">{{ result.receiptCode }}</p>
          <p class="mt-2"><span class="badge" :class="STATUS_TEXT[result.status]?.[1]" data-status-badge>{{ STATUS_TEXT[result.status]?.[0] || result.status }}</span></p>
          <p class="mt-2 text-sm">ยื่นเมื่อ {{ day(result.submittedAt) }}<template v-if="result.reviewedAt"> · ตรวจเมื่อ {{ day(result.reviewedAt) }}</template></p>
          <p v-if="result.reason" class="mt-1 text-sm">เหตุผล: {{ REASON_TEXT[result.reason] || result.reason }}</p>
          <template v-if="result.status === 'APPROVED'"><p class="mt-2 text-sm text-base-content/80">เจ้าหน้าที่จะแจ้งการรับสติกเกอร์ QR</p>
            <RouterLink class="btn btn-primary btn-sm mt-3 min-h-11" :to="{ name: 'owner-activate', query: { r: result.receiptCode } }" data-status-activate>เปิดใช้บัญชีเจ้าของรถ</RouterLink></template>
        </div>
      </form>
    </section>
  </main>
</template>
