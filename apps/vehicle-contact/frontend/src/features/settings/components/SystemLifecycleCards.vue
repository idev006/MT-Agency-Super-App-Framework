<script setup>
import { computed } from 'vue'
import { RESET_OFF_REASONS, formatThaiDateTime } from '../../../domain/settings/system-lifecycle.js'

// VC-ADR-063: UC-ADMIN-05 (state only — a one-time init, done 2026-11-29; its workflow was removed 2026-12-04) and, when the
// test-data reset (UC-ADMIN-04) is off, why. When it is available the page shows SystemResetPanel instead of the second card.
const props = defineProps({ lifecycle: { type: Object, required: true }, showResetCard: { type: Boolean, default: true } })
const init = computed(() => props.lifecycle.init)
const reset = computed(() => props.lifecycle.testDataReset)
const initializedAt = computed(() => formatThaiDateTime(init.value.at))
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="system-init-title" data-system-init>
    <div class="card-body gap-3">
      <h2 id="system-init-title" class="card-title">ตั้งต้นระบบก่อนใช้งานจริง <span class="badge badge-ghost font-normal">UC-ADMIN-05</span></h2>
      <p class="text-sm text-base-content/80">ล้างข้อมูลทดสอบทั้งหมดครั้งเดียวก่อนเปิดใช้งานจริง เก็บไว้เฉพาะข้อมูลหลัก ผู้ดูแลระบบ 1 คน และหน่วยงานจริง สำรองข้อมูลทั้งฐานก่อนลบเสมอ งานนี้ใช้ครั้งเดียวและทำไปแล้ว การเตรียมระบบครั้งต่อไปใช้ "Init สำหรับนำเสนอ" หรือ "Init สำหรับใช้งานจริง" (เฉพาะเจ้าของข้อมูล)</p>
      <div v-if="init.status === 'INITIALIZED'" class="alert alert-success" role="status" data-init-status="INITIALIZED">
        <div>
          <p class="font-semibold">ตั้งต้นระบบแล้ว<template v-if="initializedAt"> เมื่อ {{ initializedAt }}</template></p>
          <p v-if="init.runLabel" class="text-sm">ชุดงาน: <span class="font-mono">{{ init.runLabel }}</span></p>
          <p v-if="init.backupUri" class="text-sm break-all">ไฟล์สำรองก่อนลบ: <span class="font-mono">{{ init.backupUri }}</span> (เก็บไว้ 90 วัน)</p>
        </div>
      </div>
      <div v-else-if="init.status === 'IN_PROGRESS'" class="alert alert-warning" role="status" data-init-status="IN_PROGRESS"><span>กำลังตั้งต้นระบบ กรุณารอจนเสร็จ</span></div>
      <div v-else class="alert" role="status" data-init-status="NOT_INITIALIZED"><span>ยังไม่ได้ตั้งต้นระบบ</span></div>
    </div>
  </section>

  <section v-if="showResetCard && !reset.available" class="card card-border bg-base-200/60 shadow-none mt-6" aria-labelledby="test-reset-off-title" data-system-reset-off>
    <div class="card-body gap-2">
      <h2 id="test-reset-off-title" class="card-title text-base-content/70">ล้างข้อมูลทดสอบ <span class="badge badge-ghost font-normal">UC-ADMIN-04</span></h2>
      <p class="text-sm text-base-content/80">ใช้เฉพาะช่วงพัฒนาและทดสอบ ลบข้อมูลการใช้งานเพื่อเริ่มทดสอบใหม่</p>
      <p class="font-semibold" data-reset-off-reason>{{ RESET_OFF_REASONS[reset.reason] || 'ปิดอยู่' }}</p>
    </div>
  </section>
</template>
