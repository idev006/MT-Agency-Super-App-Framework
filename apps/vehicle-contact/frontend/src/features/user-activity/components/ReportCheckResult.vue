<script setup>
import { thaiDateTime } from '../../../domain/audit/user-activity.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { REPORT_ERROR_TEXT } from '../useUserActivity.js'

// UC-ADMIN-13 (VC-ADR-090): what the check of a report file says — a user report names the user, a vehicle report the plate.
// `check` = createReportCheck().check.value
defineProps({ check: { type: Object, required: true } })
const errorText = (f) => REPORT_ERROR_TEXT[f?.code] || `ทำไม่สำเร็จ (${f?.code || 'ไม่ทราบสาเหตุ'})`
const rangeText = (r) => (r.from || r.to ? `${r.from || 'แรกสุด'} ถึง ${r.to || 'วันที่ออกรายงาน'}` : 'ทั้งหมดที่ระบบเก็บไว้')
const whoText = (r) => (r.reportKind === 'VEHICLE' ? `รถ ${[r.plate, provinceLabel(r.province) || r.province].filter(Boolean).join(' ')}` : `ผู้ใช้ ${r.username}`)
</script>

<template>
  <div v-if="check.phase === 'working'" role="status">กำลังตรวจ {{ check.fileName }}…</div>
  <div v-else-if="check.phase === 'done' && check.result.match" class="alert alert-success items-start shadow-none" role="status" data-check-match>
    <div><p><strong>ตรงกับรายงานที่ระบบออก</strong> — {{ check.result.title ? `${check.result.title} ` : '' }}{{ check.result.reportId }}</p>
      <p class="text-sm">{{ whoText(check.result) }} · ช่วง {{ rangeText(check.result) }} · {{ Number(check.result.rows || 0).toLocaleString('th-TH') }} รายการ · ออกเมื่อ {{ thaiDateTime(check.result.issuedAt) }}<template v-if="check.result.reference"> · อ้างอิง {{ check.result.reference }}</template></p></div>
  </div>
  <div v-else-if="check.phase === 'done'" class="alert alert-warning shadow-none" role="status" data-check-nomatch>ไม่ตรงกับรายงานใดที่ระบบออก — ไฟล์อาจถูกแก้ไข หรือไม่ได้มาจากระบบนี้</div>
  <div v-else-if="check.phase === 'error'" class="alert alert-error shadow-none" role="alert">{{ errorText(check.failure) }}</div>
</template>
