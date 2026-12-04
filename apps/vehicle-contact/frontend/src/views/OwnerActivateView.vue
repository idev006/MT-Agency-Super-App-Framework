<script setup>
import { computed, inject, ref } from 'vue'
import { useRoute } from 'vue-router'
import { publicRegistrationRepositoryKey } from '../application/registrations/registration-intake-port.js'
import { formatThaiPhone, storedPhone } from '../domain/reference/vehicle-presentation.js'

// VC-ADR-086 PR 2 (UC-OWNER-02): the vehicle owner opens his own account, or sets a new password, with no system admin —
// the receipt of an APPROVED request + the contact phone given in it + a password he chooses. Username = the phone.
// Every miss reads the same (the server gives no hint which part was wrong); the message says what to do next.
const repository = inject(publicRegistrationRepositoryKey)
const route = useRoute()
const receipt = ref(typeof route.query.r === 'string' ? route.query.r.toUpperCase() : '')
const phone = ref('')
const password = ref('')
const confirm = ref('')
const showPassword = ref(false)
const phase = ref('idle') // idle | sending | done | error
const result = ref(null)
const failure = ref('')
const RECEIPT = /^P6-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$/
const phoneDigits = computed(() => storedPhone(phone.value)) // any typed form → 0812345678 (the account username; every backend version takes it)
const receiptOk = computed(() => RECEIPT.test(receipt.value.trim().toUpperCase()))
const phoneOk = computed(() => Boolean(phoneDigits.value))
const lengthOk = computed(() => password.value.length >= 12 && password.value.length <= 128)
const sameOk = computed(() => password.value === confirm.value)
const valid = computed(() => receiptOk.value && phoneOk.value && lengthOk.value && sameOk.value)
const ERROR_TEXT = Object.freeze({
  ACTIVATION_NOT_MATCHED: 'ข้อมูลไม่ตรง หรือคำขอยังไม่อนุมัติ — ตรวจเลขรับคำขอและเบอร์โทร (ต้องเป็นเบอร์ผู้ติดต่อหลักที่กรอกในคำขอ) ตรวจสถานะคำขอก่อน หรือติดต่อหน่วยงานที่ลงทะเบียน',
  RATE_LIMITED: 'ลองหลายครั้งเกินไป กรุณารอ 1 ชั่วโมงแล้วลองใหม่',
  INVALID_PASSWORD: 'รหัสผ่านต้องยาว 12–128 ตัวอักษร',
  INVALID_REQUEST: 'รูปแบบเลขรับคำขอหรือเบอร์โทรไม่ถูกต้อง',
  BUSY: 'ระบบกำลังทำรายการของเบอร์นี้อยู่ กรุณาลองใหม่อีกครั้ง',
})
// the username = the phone in the stored form (0812345678); shown 08-1234-5678 (PhonePolicy, one rule with the core)
async function activate() {
  if (!valid.value || phase.value === 'sending') return
  phase.value = 'sending'; failure.value = ''; result.value = null
  try {
    result.value = await repository.activateOwner({ receiptCode: receipt.value.trim().toUpperCase(), phone: phoneDigits.value, newPassword: password.value })
    password.value = ''; confirm.value = ''; phase.value = 'done'
  } catch (error) { failure.value = ERROR_TEXT[error?.code] || `ทำรายการไม่สำเร็จ (${error?.code || 'ERROR'})`; phase.value = 'error' }
}
</script>

<template>
  <main class="min-h-dvh bg-base-200 px-3 py-6 sm:px-6" data-owner-activate>
    <section class="card card-border mx-auto max-w-lg bg-base-100" aria-labelledby="activate-title">
      <div v-if="phase === 'done' && result" class="card-body gap-4" role="status" data-activate-done>
        <span class="badge badge-success">{{ result.created ? 'เปิดใช้บัญชีแล้ว' : 'ตั้งรหัสผ่านใหม่แล้ว' }}</span>
        <h1 id="activate-title" class="card-title text-2xl">ชื่อผู้ใช้ของท่านคือ</h1>
        <p class="font-mono text-3xl font-bold tracking-wider" data-activate-username>{{ formatThaiPhone(result.username) }}</p>
        <p class="text-sm leading-6 text-base-content/80">เข้าสู่ระบบด้วยเบอร์มือถือนี้ (พิมพ์ตัวเลขติดกัน) และรหัสผ่านที่เพิ่งตั้ง เพื่อดูรถของท่านและขอแก้ไขข้อมูลผู้ติดต่อ<template v-if="!result.created"> — อุปกรณ์อื่นที่เคยเข้าสู่ระบบไว้จะถูกออกจากระบบ</template></p>
        <RouterLink class="btn btn-primary min-h-11" :to="{ name: 'sign-in', query: { u: result.username } }" data-activate-signin>ไปหน้าเข้าสู่ระบบ</RouterLink>
      </div>
      <form v-else class="card-body gap-4" @submit.prevent="activate">
        <p class="text-sm font-semibold text-base-content/80">ตำรวจภูธรภาค 6</p>
        <h1 id="activate-title" class="card-title text-2xl">เปิดใช้บัญชีเจ้าของรถ / ลืมรหัสผ่าน</h1>
        <p class="text-sm leading-6 text-base-content/80">ใช้ได้เมื่อคำขอลงทะเบียนได้รับอนุมัติแล้ว ชื่อผู้ใช้คือเบอร์มือถือ ถ้าลืมรหัสผ่าน กรอกแบบเดียวกันเพื่อตั้งรหัสใหม่</p>
        <label class="field-stack"><span class="label-text font-semibold">เลขรับคำขอ</span>
          <input v-model="receipt" class="input input-bordered w-full font-mono uppercase" maxlength="10" placeholder="P6-XXXX-XX" autocomplete="off" required data-activate-receipt /></label>
        <label class="field-stack"><span class="label-text font-semibold">เบอร์มือถือผู้ติดต่อหลัก (ที่กรอกในคำขอ)</span>
          <input v-model="phone" class="input input-bordered w-full" type="tel" inputmode="tel" maxlength="16" placeholder="08-xxxx-xxxx" autocomplete="tel" required data-activate-phone />
          <small v-if="phone && !phoneOk" class="text-error">เบอร์โทรไม่ถูกต้อง</small></label>
        <label class="field-stack"><span class="label-text font-semibold">รหัสผ่านใหม่ (อย่างน้อย 12 ตัว)</span>
          <div class="join w-full">
            <input v-model="password" class="input join-item input-bordered min-w-0 flex-1" :type="showPassword ? 'text' : 'password'" autocomplete="new-password" maxlength="128" required data-activate-password />
            <button class="btn join-item" type="button" @click="showPassword = !showPassword">{{ showPassword ? 'ซ่อน' : 'แสดง' }}</button>
          </div>
          <small v-if="password && !lengthOk" class="text-error">ยังสั้นไป ({{ password.length }}/12) — ใช้ประโยคที่จำง่ายได้</small></label>
        <label class="field-stack"><span class="label-text font-semibold">ยืนยันรหัสผ่านใหม่</span>
          <input v-model="confirm" class="input input-bordered w-full" :type="showPassword ? 'text' : 'password'" autocomplete="new-password" maxlength="128" required data-activate-confirm />
          <small v-if="confirm && !sameOk" class="text-error">รหัสผ่านทั้งสองช่องไม่ตรงกัน</small></label>
        <button class="btn btn-primary min-h-11" type="submit" :disabled="!valid || phase === 'sending'" data-activate-submit><span v-if="phase === 'sending'" class="loading loading-spinner loading-sm"></span>เปิดใช้บัญชี</button>
        <div v-if="phase === 'error'" class="alert alert-error" role="alert" data-activate-error><span>{{ failure }}</span></div>
        <p class="text-sm"><RouterLink class="link link-primary" :to="{ name: 'registration-status', query: receiptOk ? { r: receipt.trim().toUpperCase() } : {} }">ตรวจสถานะคำขอ</RouterLink> · <RouterLink class="link link-primary" :to="{ name: 'sign-in' }">เข้าสู่ระบบ</RouterLink></p>
      </form>
    </section>
  </main>
</template>
