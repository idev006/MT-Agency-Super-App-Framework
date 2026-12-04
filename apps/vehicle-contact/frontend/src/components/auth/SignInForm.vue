<script setup>
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { forgetRememberedUsername, loadRememberedCredentials, saveRememberedCredentials } from '../../application/auth/remembered-credentials.js'
import { useSessionStore } from '../../stores/session.js'
import { signInMessage } from '../../application/auth/sign-in-messages.js'
import { safeRedirect } from '../../application/auth/safe-redirect.js'
const router = useRouter()
const route = useRoute()
const auth = useSessionStore()
const { busy, phase, endpointValid, error } = storeToRefs(auth)
// VC-ADR-086 PR 2: from the owner activation page — the new username (the phone) is filled in for him
const fromActivation = typeof route.query.u === 'string' && /^0\d{8,9}$/.test(route.query.u) ? route.query.u : ''
const form = reactive({ ...loadRememberedCredentials(), ...(fromActivation ? { username: fromActivation } : {}), password: '' })
const showPassword = ref(false)
// UAT F3: a remembered name is easy to miss when switching accounts — say whose sign-in this is, and offer another account
const remembered = ref(Boolean(form.username) && !fromActivation)
const usernameInput = ref(null)
function useAnotherAccount() { form.username = ''; remembered.value = false; usernameInput.value?.focus() }
async function submit() {
  if (!(await auth.signIn(form.username.trim(), form.password))) {
    // U12: the remembered name was refused — forget it (the field keeps what was typed for this try)
    if (error.value?.code === 'INVALID_CREDENTIALS' && forgetRememberedUsername(form.username.trim())) form.rememberUsername = false
    return
  }
  saveRememberedCredentials({ username: form.username.trim(), rememberUsername: form.rememberUsername })
  // the password is not cleared here: the form unmounts on the route change, and browsers offer "save password"
  // only when the field still holds it at that moment (bug 2026-12-04: "กดจำ แต่ครั้งหน้ายังต้องใส่รหัสเอง")
  const back = safeRedirect(route.query.redirect)
  await router.replace(back || { name: 'dashboard' })
}
</script>
<template>
  <form class="space-y-5" method="post" action="#" name="p6vc-signin" @submit.prevent="submit">
    <label class="field-stack"><span class="label-text font-semibold">ชื่อผู้ใช้</span><input id="p6vc-username" ref="usernameInput" v-model="form.username" name="username" class="input input-bordered" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" required @input="remembered = false" /></label>
    <p v-if="remembered && form.username" class="-mt-3 flex flex-wrap items-center gap-x-2 text-sm text-base-content/80" data-remembered-user>จะเข้าสู่ระบบในชื่อ <strong>{{ form.username }}</strong><button class="link link-primary min-h-11" type="button" data-other-account @click="useAnotherAccount">ใช้บัญชีอื่น</button></p>
    <label class="field-stack">
      <span class="label-text font-semibold">รหัสผ่าน</span>
      <div class="join w-full">
        <input id="p6vc-password" v-model="form.password" name="password" class="input join-item input-bordered min-w-0 flex-1" :type="showPassword ? 'text' : 'password'" autocomplete="current-password" required />
        <button class="btn join-item" type="button" @click="showPassword = !showPassword">{{ showPassword ? 'ซ่อน' : 'แสดง' }}</button>
      </div>
    </label>
    <div class="space-y-2 rounded-xl border border-base-300 p-3">
      <label class="flex cursor-pointer items-center gap-3 text-sm"><input v-model="form.rememberUsername" class="checkbox checkbox-primary checkbox-sm" type="checkbox" /><span>จำชื่อผู้ใช้บนอุปกรณ์นี้</span></label>
      <p class="text-xs text-base-content/70" data-password-hint>ระบบไม่เก็บรหัสผ่านเอง — ถ้าต้องการให้จำรหัสผ่าน ให้กด "บันทึก" เมื่อเบราว์เซอร์ถามหลังเข้าสู่ระบบ (ใช้กับเครื่องส่วนตัวเท่านั้น)</p>
    </div>
    <div v-if="error" class="alert alert-error items-start text-sm" role="alert"><span aria-hidden="true">!</span><div><p class="font-semibold">{{ signInMessage(error) }}</p><small class="font-mono opacity-80">{{ error.code }}<template v-if="error.requestId"> · {{ error.requestId }}</template></small></div></div>
    <button class="btn btn-primary w-full" type="submit" :disabled="busy || !endpointValid || !form.username.trim() || !form.password">
      <span v-if="phase === 'signing-in'" class="loading loading-spinner loading-sm"></span>{{ phase === 'signing-in' ? 'กำลังเข้าสู่ระบบ' : 'เข้าสู่ระบบ' }}
    </button>
    <p v-if="!endpointValid" class="alert alert-warning text-sm" role="alert">ยังไม่ได้กำหนดการเชื่อมต่อระบบในรุ่นนี้ กรุณาติดต่อผู้ดูแลระบบ</p>
  </form>
</template>
