<script setup>
import { computed, onMounted, ref } from 'vue'
import BackupRestoreForm from './BackupRestoreForm.vue'
import RestoreAllDialog from './RestoreAllDialog.vue'
import { BACKUP_PROBLEMS, backupDateText, backupErrorText, backupSizeText, drillSummary, failedResult } from '../../../domain/settings/backup-review.js'
import { lifecycleError } from '../../../domain/settings/system-mode.js'

// VC-ADR-078 PR 3 (UC-ADMIN-08; any SYSTEM_ADMIN since VC-ADR-079): an admin looks into the nightly backup sets — READ ONLY. "ตรวจชุดนี้" checks every
// table of one set against its manifest (size, sha256, rows) and compares it with the data now = the restore drill (B2).
// The server answers counts only (never row content). Restoring rows: PR 4 (BackupRestoreForm); the whole system: PR 5
// (RestoreAllDialog, 4 confirmations; the run is followed by the lifecycle panel).
const props = defineProps({ repository: { type: Object, required: true } })
const emit = defineEmits(['restore-started']) // VC-ADR-078 PR 5: the page hands the run to the lifecycle panel (progress)
const restoreAll = ref('') // the set whose whole-system restore dialog is open
const sets = ref([])
const tables = ref([])
const keep = ref(14)
const restorable = ref([])
const restoring = ref('') // the table whose restore form is open (VC-ADR-078 PR 4)
const loadError = ref('')
const loading = ref(true)
const date = ref('')
const results = ref([])
const running = ref(false)
const done = ref(false)
// VC-ADR-082 (UC-ADMIN-11): back up now — one confirm, then the run is followed by the lifecycle panel; the list is read
// again when it ends (the page calls load)
const askBackup = ref(false)
const backingUp = ref(false)
const backupError = ref('')

const dateText = backupDateText
const sizeText = backupSizeText
const n = (v) => (Number.isFinite(v) ? v.toLocaleString('th-TH') : v) // 1,749 (owner 2026-12-04)
const PROBLEM = BACKUP_PROBLEMS
const message = backupErrorText
const completeSets = computed(() => sets.value.filter((s) => s.complete))
const summary = computed(() => drillSummary(results.value, tables.value.length))
const allVerified = computed(() => done.value && summary.value.passed)
const differences = computed(() => summary.value.differences)
const skipped = computed(() => results.value.filter((r) => r.notInSet).length)

async function load() {
  loading.value = true; loadError.value = ''
  try {
    const r = await props.repository.backupList()
    sets.value = r.sets; tables.value = r.tables; keep.value = r.keep || 14; restorable.value = r.restorable || []
    date.value = completeSets.value[0]?.date || ''
  } catch (error) { loadError.value = message(error?.code) }
  finally { loading.value = false }
}
async function check() {
  if (!date.value || running.value) return
  running.value = true; done.value = false; results.value = []; restoring.value = ''; restoreAll.value = ''
  for (const table of tables.value) {
    try { results.value.push(await props.repository.backupCompare({ date: date.value, table })) }
    catch (error) { results.value.push(failedResult(table, error?.code)) }
  }
  running.value = false; done.value = true
}
const canRestore = (r) => r.verified && restorable.value.includes(r.table) && (r.missingNow > 0 || r.changed > 0)
// after a restore the table is compared again, so the numbers show what is now true
async function recheck(table) {
  const i = results.value.findIndex((r) => r.table === table)
  try { results.value[i] = await props.repository.backupCompare({ date: date.value, table }) } catch (error) { results.value[i] = failedResult(table, error?.code) }
}
async function backupNow() {
  backingUp.value = true; backupError.value = ''
  try { const { runId } = await props.repository.backupNow(); askBackup.value = false; emit('restore-started', { runId, kind: 'BACKUP', backup: false }) }
  catch (error) { backupError.value = lifecycleError(error?.code || 'UNEXPECTED_ERROR') }
  finally { backingUp.value = false }
}
defineExpose({ load })
onMounted(load)
</script>

<template>
  <section class="card border border-base-300 bg-base-100" aria-labelledby="backup-review-title">
    <div class="card-body gap-4">
      <div>
        <h2 id="backup-review-title" class="card-title text-lg">สำรองข้อมูล</h2>
        <p class="text-sm text-base-content/70">ระบบสำรองทุกคืนตี 3:30 เป็นไฟล์ข้อความ <code>.jsonl</code> ใน Google Drive ส่วนตัว เก็บ {{ keep }} ชุดล่าสุด · การตรวจไม่แก้ข้อมูล การกู้ต้องยืนยันก่อนเสมอ</p>
      </div>
      <div class="flex flex-wrap items-center gap-2" data-backup-now>
        <button v-if="!askBackup" class="btn btn-outline min-h-11" type="button" @click="askBackup = true; backupError = ''">สำรองข้อมูลตอนนี้…</button>
        <template v-else>
          <p class="text-sm">สำรองข้อมูลทุกตารางตอนนี้เป็นชุดใหม่ (ระบุวันและเวลา) ไม่แก้ข้อมูลในระบบ · วันละไม่เกิน 6 ครั้ง ห่างกัน 10 นาที</p>
          <button class="btn btn-primary min-h-11" type="button" :disabled="backingUp" @click="backupNow">{{ backingUp ? 'กำลังเริ่ม…' : 'ยืนยันสำรองข้อมูล' }}</button>
          <button class="btn btn-ghost min-h-11" type="button" :disabled="backingUp" @click="askBackup = false">ยกเลิก</button>
        </template>
        <p v-if="backupError" class="w-full text-sm text-error" role="alert">{{ backupError }}</p>
      </div>
      <p v-if="loading" class="text-sm" role="status">กำลังโหลดรายการชุดสำรอง…</p>
      <div v-else-if="loadError" class="alert alert-warning" role="alert">{{ loadError }}</div>
      <template v-else>
        <p v-if="!sets.length" class="text-sm">ยังไม่มีชุดสำรอง (ชุดแรกจะเกิดหลังงานกลางคืน)</p>
        <div v-else class="p6-table-wrap" tabindex="0" role="region" aria-label="รายการชุดสำรอง (เลื่อนได้)">
          <table class="p6-table" aria-label="ชุดสำรองข้อมูล">
            <thead><tr><th>วันที่</th><th>สถานะ</th><th class="p6-col-number">ไฟล์</th><th class="p6-col-number">ขนาด</th></tr></thead>
            <tbody>
              <tr v-for="s in sets" :key="s.date">
                <td>{{ dateText(s.date) }}<span v-if="s.pre" class="badge badge-ghost badge-sm ml-1">ระหว่างวัน</span></td>
                <td><span :class="['badge', s.complete ? 'badge-success' : 'badge-warning']">{{ s.complete ? 'สมบูรณ์' : 'ไม่สมบูรณ์ ห้ามใช้' }}</span></td>
                <td class="p6-col-number">{{ n(s.files) }}</td><td class="p6-col-number">{{ sizeText(s.bytes) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="completeSets.length" class="flex flex-wrap items-end gap-3">
          <label class="form-control">
            <span class="label-text text-sm">ชุดที่จะตรวจ</span>
            <select v-model="date" class="select select-bordered min-h-11" :disabled="running" aria-label="เลือกชุดสำรองที่จะตรวจ">
              <option v-for="s in completeSets" :key="s.date" :value="s.date">{{ dateText(s.date) }}</option>
            </select>
          </label>
          <button class="btn btn-primary min-h-11" type="button" :disabled="running || !date" @click="check">
            {{ running ? `กำลังตรวจ ${results.length}/${tables.length}…` : 'ตรวจชุดนี้และเทียบกับข้อมูลตอนนี้' }}
          </button>
        </div>
        <div v-if="done" :class="['alert', allVerified ? 'alert-success' : 'alert-error']" role="status">
          <span v-if="allVerified">ไฟล์ทั้ง {{ tables.length - skipped }} ตารางถูกต้องครบ ใช้กู้คืนได้<template v-if="skipped"> (ข้าม {{ skipped }} ตารางที่ไม่มีในชุดนี้)</template> · ต่างจากตอนนี้ {{ differences }} แถว (เปลี่ยน / หายไป)</span>
          <span v-else>พบปัญหาในชุดนี้ — ดูช่อง "ผลตรวจไฟล์" ด้านล่าง</span>
        </div>
        <div v-if="allVerified" class="flex flex-wrap items-center justify-between gap-2 rounded-box border border-error/40 p-3">
          <p class="text-sm">กู้ทั้งระบบให้กลับเป็นตามชุดนี้ (แถวที่สร้างหลังชุดนี้จะถูกลบ · สำรองข้อมูลตอนนี้ก่อนเสมอ · ยืนยัน 4 ขั้น)</p>
          <button class="btn btn-error btn-outline min-h-11" type="button" @click="restoreAll = date">กู้ทั้งระบบจากชุดนี้…</button>
        </div>
        <div v-if="results.length" class="p6-table-wrap" tabindex="0" role="region" aria-label="ผลตรวจรายตาราง (เลื่อนได้)">
          <table class="p6-table" aria-label="ผลตรวจและเทียบรายตาราง">
            <thead><tr><th>ตาราง</th><th class="p6-col-number">ในชุดสำรอง</th><th class="p6-col-number">ตอนนี้</th><th class="p6-col-number">เหมือนเดิม</th>
              <th class="p6-col-number">เปลี่ยน</th><th class="p6-col-number">หายไป</th><th class="p6-col-number">ใหม่</th><th>ผลตรวจไฟล์</th><th><span class="sr-only">กู้</span></th></tr></thead>
            <tbody>
              <tr v-for="r in results" :key="r.table">
                <td><code>{{ r.table }}</code></td>
                <template v-if="r.failed"><td colspan="6" :class="r.notInSet ? 'text-base-content/70' : 'text-error'">{{ r.failed }}</td><td>{{ r.notInSet ? '— ข้าม' : '✖' }}</td><td></td></template>
                <template v-else>
                  <td class="p6-col-number">{{ n(r.backupRows) }}</td><td class="p6-col-number">{{ n(r.currentRows) }}</td><td class="p6-col-number">{{ n(r.same) }}</td>
                  <td class="p6-col-number">{{ n(r.changed) }}</td><td :class="['p6-col-number', r.missingNow ? 'font-semibold text-warning' : '']">{{ n(r.missingNow) }}</td><td class="p6-col-number">{{ n(r.newSince) }}</td>
                  <td>{{ r.verified ? '✔ ถูกต้อง' : '✖ ' + r.problems.map((p) => PROBLEM[p.code] || p.code).join(', ') }}</td>
                  <td><button v-if="canRestore(r)" class="btn btn-sm btn-outline min-h-11 whitespace-nowrap" type="button" :aria-label="`กู้แถวของ ${r.table}`" @click="restoring = r.table">กู้แถว…</button></td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
        <BackupRestoreForm v-if="restoring && results.find((r) => r.table === restoring)" :key="restoring" :repository="repository" :date="date"
          :result="results.find((r) => r.table === restoring)" @restored="recheck" @close="restoring = ''" />
        <RestoreAllDialog v-if="restoreAll" :open="Boolean(restoreAll)" :set-id="restoreAll" :repository="repository"
          @close="restoreAll = ''" @started="emit('restore-started', $event)" />
      </template>
    </div>
  </section>
</template>
