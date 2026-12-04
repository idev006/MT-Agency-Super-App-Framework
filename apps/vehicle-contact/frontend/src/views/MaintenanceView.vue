<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import { thaiDateTime } from '../domain/settings/maintenance.js'
import { useMaintenanceStore } from '../stores/maintenance.js'

// VC-ADR-083 (UC-ADMIN-12): the server answered MAINTENANCE_MODE — the system is closed and this user is not a SYSTEM_ADMIN.
// Shows the admin's message and when the system opens; checks again every minute and goes back by itself when it is open.
const POLL_MS = 60000
const logo = `${import.meta.env.BASE_URL}police6-logo-sm.png`
const maintenance = useMaintenanceStore()
const { current } = storeToRefs(maintenance)
const route = useRoute()
const router = useRouter()
const checking = ref(false)
let timer = 0
async function check() {
  checking.value = true
  const m = await maintenance.load()
  checking.value = false
  if (m && m.state !== 'ACTIVE') {
    const back = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/') ? route.query.redirect : '/app/dashboard'
    await router.replace(back)
  }
}
onMounted(() => { check(); timer = setInterval(check, POLL_MS) })
onBeforeUnmount(() => clearInterval(timer))
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-base-200 p-4" data-maintenance-screen>
    <section class="card w-full max-w-lg bg-base-100 shadow-xl" aria-labelledby="maintenance-title">
      <div class="card-body items-center gap-4 text-center">
        <img class="h-auto w-16" :src="logo" alt="ตราตำรวจภูธรภาค 6" width="64" height="65" />
        <h1 id="maintenance-title" class="text-2xl font-bold">ระบบปิดปรับปรุงชั่วคราว</h1>
        <p class="whitespace-pre-line text-base leading-7" data-maintenance-message>{{ current?.message || 'ระบบปิดปรับปรุงชั่วคราว ขออภัยในความไม่สะดวก' }}</p>
        <p v-if="current?.state === 'ACTIVE'" class="font-semibold" data-maintenance-until>เปิดให้ใช้งานอีกครั้ง {{ thaiDateTime(current.endsAt) }}</p>
        <p class="text-sm text-base-content/70" role="status">หน้านี้ตรวจสถานะทุก 1 นาที และพากลับเข้าระบบเองเมื่อเปิดใช้งานแล้ว</p>
        <div class="card-actions flex-wrap justify-center">
          <button class="btn btn-primary" type="button" :disabled="checking" @click="check"><span v-if="checking" class="loading loading-spinner loading-sm"></span>ตรวจอีกครั้ง</button>
          <RouterLink class="btn btn-ghost" :to="{ name: 'sign-in' }">ผู้ดูแลระบบเข้าสู่ระบบ</RouterLink>
        </div>
      </div>
    </section>
  </main>
</template>
