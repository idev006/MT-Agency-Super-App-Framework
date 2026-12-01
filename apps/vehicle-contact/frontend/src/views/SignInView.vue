<script setup>
import SignInForm from '../components/auth/SignInForm.vue'
import { computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { modeLabels } from '../domain/settings/system-mode.js'
import { useSessionStore } from '../stores/session.js'
// Owner 2026-12-01 ("หน้าจอล็อกอินดูกระจอก" → design A "ทางการ"; then "คง DaisyUI theme ไว้"): the layout is fixed, the colours come
// from the theme (the p6 theme by default). No theme picker here (it stays in the app header). Sign-in behaviour unchanged.
const auth = useSessionStore()
const { systemMode } = storeToRefs(auth)
// F12: sent here because the session ended (idle / expired) — say so plainly instead of a red error code
const route = useRoute()
const expired = computed(() => route.query.reason === 'session-expired')
if (expired.value && ['UNAUTHENTICATED', 'SESSION_EXPIRED', 'SESSION_IDLE_EXPIRED'].includes(auth.error?.code)) auth.error = null
onMounted(() => auth.loadSystemMode())
</script>
<template>
  <main class="signin-official min-h-dvh bg-base-200 p-0 sm:p-6 lg:p-10">
    <div class="mx-auto grid min-h-dvh max-w-6xl overflow-hidden bg-base-100 sm:min-h-[calc(100dvh-3rem)] sm:rounded-2xl sm:border sm:border-base-300 sm:shadow-xl lg:grid-cols-[1.05fr_.95fr]">
      <section class="signin-brand relative flex flex-col justify-between gap-6 overflow-hidden px-6 py-7 lg:p-12" aria-label="ศูนย์ประสานข้อมูลยานพาหนะ">
        <div class="relative z-10 flex items-center gap-3">
          <span class="signin-seal" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 2.8 4.5 5.6v5.9c0 4.6 3.1 8.4 7.5 9.7 4.4-1.3 7.5-5.1 7.5-9.7V5.6z" /><path d="m8.6 12.1 2.4 2.4 4.6-4.8" stroke-linecap="round" /></svg></span>
          <span><strong class="block text-base tracking-wide signin-strong">ตำรวจภูธรภาค 6</strong><small class="signin-muted">P6 Vehicle Contact</small></span>
        </div>
        <div class="relative z-10 max-w-lg">
          <h1 class="text-3xl font-bold leading-tight signin-strong lg:text-5xl">ศูนย์ประสาน<br />ข้อมูลยานพาหนะ</h1>
          <span class="signin-rule" aria-hidden="true"></span>
          <ul class="signin-points hidden space-y-3 text-base leading-7 lg:block">
            <li>ค้นหาทะเบียนหรือสแกน QR เพื่อติดต่อผู้ประสานงาน</li>
            <li>ตรวจสอบคำขอลงทะเบียนพร้อมภาพหลักฐาน</li>
            <li>ทุกการเข้าถึงข้อมูลถูกบันทึกเพื่อการตรวจสอบ</li>
          </ul>
        </div>
        <p class="signin-muted relative z-10 hidden text-sm lg:block">ใช้งานเฉพาะเจ้าหน้าที่และผู้ที่ได้รับอนุญาตเท่านั้น</p>
      </section>
      <section class="flex flex-col px-6 py-8 sm:p-10 lg:p-12">
        <div class="mx-auto my-auto w-full max-w-sm">
          <span class="badge badge-sm mb-4" :class="modeLabels(systemMode).badgeClass" data-signin-mode>{{ systemMode ? modeLabels(systemMode).footer : 'ระบบทดสอบ · ข้อมูลสมมติเท่านั้น' }}</span>
          <h2 class="signin-title text-3xl font-bold">เข้าสู่ระบบ</h2>
          <p class="mt-2 mb-7 leading-7 text-base-content/80">ใช้ชื่อผู้ใช้และรหัสผ่านที่ได้รับจากผู้ดูแลระบบ</p>
          <div v-if="expired" class="alert alert-info mb-5 text-sm" role="status" data-session-expired><span>เซสชันหมดอายุ (ไม่ได้ใช้งานนานเกินกำหนด) กรุณาเข้าสู่ระบบใหม่</span></div>
          <SignInForm />
          <p class="mt-6 border-t border-base-300 pt-4 text-sm text-base-content/80">เพื่อความปลอดภัย การเข้าสู่ระบบแยกตามแท็บ เปิดแท็บใหม่ต้องเข้าสู่ระบบอีกครั้ง</p>
        </div>
      </section>
    </div>
  </main>
</template>
<style scoped>
/* colours come from the theme (p6 by default: primary = navy, accent = gold), so the page follows the user's theme */
.signin-brand { background: var(--color-neutral); color: color-mix(in oklab, var(--color-neutral-content) 82%, var(--color-neutral)); }
.signin-brand::after { position: absolute; right: -6rem; bottom: -6rem; width: 22rem; height: 22rem; border: 1px solid color-mix(in oklab, var(--color-accent) 30%, transparent); border-radius: 999px; content: ""; }
.signin-seal { display: grid; width: 2.75rem; height: 2.75rem; place-items: center; border: 1px solid color-mix(in oklab, var(--color-accent) 65%, transparent); border-radius: var(--radius-field, 0.5rem); color: var(--color-accent); }
.signin-strong { color: var(--color-neutral-content); }
.signin-muted { color: color-mix(in oklab, var(--color-neutral-content) 72%, var(--color-neutral)); }
.signin-rule { display: block; width: 3rem; height: 3px; margin: 1.25rem 0; background: var(--color-accent); }
.signin-points li { position: relative; padding-left: 1.25rem; color: color-mix(in oklab, var(--color-neutral-content) 90%, var(--color-neutral)); }
.signin-points li::before { position: absolute; top: 0.7rem; left: 0; width: 0.45rem; height: 0.45rem; background: var(--color-accent); content: ""; transform: rotate(45deg); }
.signin-official :deep(.input) { width: 100%; }
</style>
