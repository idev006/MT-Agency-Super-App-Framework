<script setup>
import { reactive } from 'vue'
import { PROVINCES } from '../../../domain/reference/provinces.js'
import { REPORT_ERROR_TEXT } from '../useUserActivity.js'
import ReportCheckResult from './ReportCheckResult.vue'

// UC-ADMIN-13 (VC-ADR-090): "who looked up / opened this vehicle" PDF report on the audit page. `work` = useVehicleAccessReport().
const props = defineProps({ work: { type: Object, required: true } })
const form = reactive({ plate: '', province: '', from: '', fromTime: '', to: '', toTime: '', reference: '' })
const errorText = (f) => REPORT_ERROR_TEXT[f?.code] || `ทำไม่สำเร็จ (${f?.code || 'ไม่ทราบสาเหตุ'})`
function pick(event) { const [file] = event.target.files || []; props.work.checkFile(file); event.target.value = '' }
</script>

<template>
  <section class="card card-border bg-base-100" aria-labelledby="vehicle-report-title" data-vehicle-access-report>
    <form class="card-body gap-3 p-4" @submit.prevent="work.makeReport(form)">
      <h2 id="vehicle-report-title" class="card-title text-base">รายงานผู้ค้นและเปิดดูข้อมูลรถ (PDF)</h2>
      <p class="text-sm opacity-80">ใครค้น / เปิดดูรถคันนี้ เมื่อไร จาก IP ใด ในช่วงวันเวลา (เวลาไทย) — นับทุกระเบียนของทะเบียนและจังหวัดนี้ ไม่ระบุวันที่ = ทั้งหมดที่ระบบยังเก็บไว้ ไม่ระบุเวลา = ทั้งวัน</p>
      <div class="flex flex-wrap gap-3">
        <label class="form-control"><span class="label-text">ทะเบียนรถ</span><input v-model="form.plate" class="input input-bordered input-sm" type="text" name="plate" maxlength="24" placeholder="เช่น กข 1234" required /></label>
        <label class="form-control"><span class="label-text">จังหวัด</span>
          <select v-model="form.province" class="select select-bordered select-sm" name="province" required>
            <option value="" disabled>เลือกจังหวัด</option>
            <option v-for="p in PROVINCES" :key="p.code" :value="p.code">{{ p.label }}</option>
          </select></label>
      </div>
      <div class="flex flex-wrap gap-3">
        <label class="form-control"><span class="label-text">ตั้งแต่วันที่</span><input v-model="form.from" class="input input-bordered input-sm" type="date" name="from" /></label>
        <label class="form-control"><span class="label-text">เวลา (ถ้ามี)</span><input v-model="form.fromTime" class="input input-bordered input-sm" type="time" name="fromTime" /></label>
        <label class="form-control"><span class="label-text">ถึงวันที่</span><input v-model="form.to" class="input input-bordered input-sm" type="date" name="to" /></label>
        <label class="form-control"><span class="label-text">เวลา (ถ้ามี)</span><input v-model="form.toTime" class="input input-bordered input-sm" type="time" name="toTime" /></label>
        <label class="form-control min-w-64 flex-1"><span class="label-text">หนังสือ / เลขอ้างอิง (ถ้ามี)</span><input v-model="form.reference" class="input input-bordered input-sm" type="text" name="reference" maxlength="200" /></label>
      </div>
      <div><button class="btn btn-primary btn-sm" type="submit" :disabled="work.report.value.phase === 'working'" data-vehicle-report-submit>{{ work.report.value.phase === 'working' ? 'กำลังสร้างรายงาน…' : 'สร้างรายงาน PDF' }}</button></div>
      <div v-if="work.report.value.phase === 'done'" class="alert alert-success items-start shadow-none" role="status" data-vehicle-report-done>
        <div class="min-w-0">
          <p>ดาวน์โหลด{{ work.report.value.result.title || 'รายงาน' }} {{ work.report.value.result.reportId }} แล้ว — {{ Number(work.report.value.result.rows || 0).toLocaleString('th-TH') }} รายการ จากผู้ใช้ {{ Number(work.report.value.result.users || 0).toLocaleString('th-TH') }} คน {{ work.report.value.result.pages }} หน้า</p>
          <p class="text-sm">ค่า SHA-256 ของไฟล์ (ระบบบันทึกไว้แล้ว ใช้ตรวจว่าไฟล์ไม่ถูกแก้ไข):</p>
          <p class="break-all font-mono text-xs">{{ work.report.value.result.sha256 }}</p>
        </div>
      </div>
      <div v-if="work.report.value.phase === 'error'" class="alert alert-error shadow-none" role="alert" data-vehicle-report-error>{{ errorText(work.report.value.failure) }}</div>
      <div class="divider my-1"></div>
      <h3 class="font-semibold">ตรวจไฟล์รายงาน</h3>
      <p class="text-sm opacity-80">เลือกไฟล์ PDF รายงานรถหรือรายงานผู้ใช้ที่ได้รับมา เบราว์เซอร์คำนวณ SHA-256 แล้วถามระบบ — ตัวไฟล์ไม่ถูกส่งขึ้นระบบ</p>
      <label class="form-control"><span class="label-text">ไฟล์รายงาน (PDF)</span><input class="file-input file-input-bordered file-input-sm" type="file" name="vehicleReportFile" accept="application/pdf,.pdf" :disabled="work.check.value.phase === 'working'" @change="pick" /></label>
      <ReportCheckResult :check="work.check.value" />
    </form>
  </section>
</template>
