<script setup>
import { reactive } from 'vue'
import DataTable from '../../../components/common/DataTable.vue'
import PaginationControl from '../../../components/common/PaginationControl.vue'
import { ACTIVITY_KIND_OPTIONS, REPORT_KIND_OPTIONS } from '../../../domain/audit/user-activity.js'
import ReportCheckResult from './ReportCheckResult.vue'
import { REPORT_ERROR_TEXT } from '../useUserActivity.js'

// UC-ADMIN-13 PR 3 (VC-ADR-090): one account's activity inside the users drawer. `work` = useUserActivity().
const props = defineProps({ work: { type: Object, required: true } })
const form = reactive({ kind: '', from: '', fromTime: '', to: '', toTime: '', reference: '' })
const columns = [
  { key: 'at', label: 'เวลา', kind: 'date' },
  { key: 'kind', label: 'ประเภท', kind: 'text' },
  { key: 'action', label: 'กิจกรรม', kind: 'text' },
  { key: 'target', label: 'ทะเบียนรถ / คำค้น', kind: 'text' },
  { key: 'result', label: 'ผล', kind: 'text' },
  { key: 'ip', label: 'IP', kind: 'code' },
]
const errorText = (f) => REPORT_ERROR_TEXT[f?.code] || `ทำไม่สำเร็จ (${f?.code || 'ไม่ทราบสาเหตุ'})`
function pick(event) { const [file] = event.target.files || []; props.work.checkFile(file); event.target.value = '' }
</script>

<template>
  <section class="space-y-6" aria-labelledby="activity-title" data-user-activity>
    <div>
      <h3 id="activity-title" class="text-base font-semibold">ประวัติการใช้งาน</h3>
      <p class="text-sm opacity-80">การค้นและเปิดดูข้อมูลรถ การแก้ไข/อนุมัติ และการเข้าสู่ระบบของบัญชีนี้ ใหม่สุดก่อน ทุกครั้งที่เปิดดูหรือออกรายงานระบบจะบันทึกไว้</p>
    </div>

    <div class="flex flex-wrap items-end gap-3">
      <label class="form-control w-56">
        <span class="label-text">ประเภทกิจกรรม</span>
        <select class="select select-bordered select-sm" name="activityKind" :value="work.kind.value" :disabled="work.phase.value === 'loading'" @change="work.setKind($event.target.value)">
          <option v-for="o in ACTIVITY_KIND_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
        </select>
      </label>
      <span v-if="work.pagination.value" class="badge badge-neutral">{{ work.pagination.value.total.toLocaleString('th-TH') }} รายการ</span>
    </div>

    <div aria-live="polite">
      <div v-if="work.phase.value === 'loading' || work.phase.value === 'idle'" class="space-y-2" role="status"><span class="sr-only">กำลังโหลดประวัติ</span><div class="skeleton h-10 w-full"></div><div class="skeleton h-10 w-full"></div></div>
      <div v-else-if="work.phase.value === 'empty'" class="alert alert-info shadow-none">ไม่มีรายการในประเภทนี้ (หรือเก่ากว่าระยะเวลาที่ระบบเก็บไว้)</div>
      <div v-else-if="work.phase.value === 'forbidden'" class="alert alert-warning shadow-none">บัญชีของคุณไม่มีสิทธิ์ดูประวัติการใช้งาน</div>
      <div v-else-if="work.phase.value === 'unauthenticated'" class="alert alert-warning shadow-none">เซสชันสิ้นสุดแล้ว เข้าสู่ระบบใหม่</div>
      <div v-else-if="work.phase.value === 'error'" class="alert alert-error items-start shadow-none" role="alert"><div><p>โหลดประวัติไม่สำเร็จ ({{ work.failure.value?.code }})</p><button class="btn btn-sm mt-2" type="button" @click="work.load">ลองอีกครั้ง</button></div></div>
      <template v-else>
        <DataTable :columns="columns" :rows="work.rows.value" row-key="key" label="ประวัติการใช้งานของบัญชีนี้" scroll-focusable />
        <PaginationControl class="mt-3" :page="work.page.value" :page-size="work.pageSize.value" :total-items="work.pagination.value.total" label="แบ่งหน้าประวัติการใช้งาน" @update:page="work.changePage" @update:page-size="work.changePageSize" />
      </template>
    </div>

    <form class="card card-border bg-base-100" data-activity-report @submit.prevent="work.makeReport(form)">
      <div class="card-body gap-3 p-4">
        <h4 class="font-semibold">สร้างรายงาน PDF (ครบทุกรายการ)</h4>
        <p class="text-sm opacity-80">สำหรับตอบหนังสือขอข้อมูล: ทุกรายการในช่วงวันเวลา (เวลาไทย) พร้อมหน้าสรุปและช่องลงนาม ไม่ระบุวันที่ = ทั้งหมดที่ระบบยังเก็บไว้ ไม่ระบุเวลา = ทั้งวัน</p>
        <label class="form-control max-w-sm"><span class="label-text">รายงานเรื่อง</span>
          <select v-model="form.kind" class="select select-bordered select-sm" name="reportKind">
            <option v-for="o in REPORT_KIND_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select></label>
        <div class="flex flex-wrap gap-3">
          <label class="form-control"><span class="label-text">ตั้งแต่วันที่</span><input v-model="form.from" class="input input-bordered input-sm" type="date" name="from" /></label>
          <label class="form-control"><span class="label-text">เวลา (ถ้ามี)</span><input v-model="form.fromTime" class="input input-bordered input-sm" type="time" name="fromTime" /></label>
          <label class="form-control"><span class="label-text">ถึงวันที่</span><input v-model="form.to" class="input input-bordered input-sm" type="date" name="to" /></label>
          <label class="form-control"><span class="label-text">เวลา (ถ้ามี)</span><input v-model="form.toTime" class="input input-bordered input-sm" type="time" name="toTime" /></label>
          <label class="form-control min-w-64 flex-1"><span class="label-text">หนังสือ / เลขอ้างอิง (ถ้ามี)</span><input v-model="form.reference" class="input input-bordered input-sm" type="text" name="reference" maxlength="200" /></label>
        </div>
        <div><button class="btn btn-primary btn-sm" type="submit" :disabled="work.report.value.phase === 'working'">{{ work.report.value.phase === 'working' ? 'กำลังสร้างรายงาน…' : 'สร้างรายงาน PDF' }}</button></div>
        <div v-if="work.report.value.phase === 'done'" class="alert alert-success items-start shadow-none" role="status" data-report-done>
          <div class="min-w-0">
            <p>ดาวน์โหลด{{ work.report.value.result.title || 'รายงาน' }} {{ work.report.value.result.reportId }} แล้ว — {{ work.report.value.result.rows.toLocaleString('th-TH') }} รายการ {{ work.report.value.result.pages }} หน้า</p>
            <p class="text-sm">ค่า SHA-256 ของไฟล์ (ระบบบันทึกไว้แล้ว ใช้ตรวจว่าไฟล์ไม่ถูกแก้ไข):</p>
            <p class="break-all font-mono text-xs">{{ work.report.value.result.sha256 }}</p>
          </div>
        </div>
        <div v-if="work.report.value.phase === 'error'" class="alert alert-error shadow-none" role="alert">{{ errorText(work.report.value.failure) }}</div>
      </div>
    </form>

    <div class="card card-border bg-base-100" data-activity-check>
      <div class="card-body gap-3 p-4">
        <h4 class="font-semibold">ตรวจไฟล์รายงาน</h4>
        <p class="text-sm opacity-80">เลือกไฟล์ PDF ที่ได้รับมา เบราว์เซอร์จะคำนวณค่า SHA-256 แล้วถามระบบว่าตรงกับรายงานที่ระบบออกหรือไม่ — ตัวไฟล์ไม่ถูกส่งขึ้นระบบ</p>
        <label class="form-control"><span class="label-text">ไฟล์รายงาน (PDF)</span><input class="file-input file-input-bordered file-input-sm" type="file" name="reportFile" accept="application/pdf,.pdf" :disabled="work.check.value.phase === 'working'" @change="pick" /></label>
        <ReportCheckResult :check="work.check.value" />
      </div>
    </div>
  </section>
</template>
