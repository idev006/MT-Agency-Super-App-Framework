<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import LifecycleInitDialog from './LifecycleInitDialog.vue'
import DataTable from '../../../components/common/DataTable.vue'
import { KIND_TEXT, LIFECYCLE_KINDS, PHASES, RESTORE_UNTOUCHED, lifecycleError, modeLabels, progressSteps, runFinished } from '../../../domain/settings/system-mode.js'
import { formatThaiDateTime } from '../../../domain/settings/system-lifecycle.js'
import { backupDateText } from '../../../domain/settings/backup-review.js'
import { useSessionStore } from '../../../stores/session.js'

// VC-ADR-068 B5: UC-ADMIN-06 / UC-ADMIN-07 for the data owner only (another admin sees nothing: the server answers
// FORBIDDEN). The run being followed is remembered in this browser (localStorage, the run id only) so closing the page
// and coming back still shows it (U8); its state is read from system.lifecycle.status every 5 seconds until it ends.
// VC-ADR-079: a SYSTEM_ADMIN who is not the data owner sees only the progress of a whole-system restore started here
const props = defineProps({ repository: { type: Object, required: true }, systemAdmin: Boolean })
const emit = defineEmits(['access', 'finished']) // 'owner' | 'hidden' | 'not-configured' — the page shows the press-limits card to the owner only
const auth = useSessionStore()
const RUN_KEY = 'p6vc-lifecycle-run'
const POLL_MS = 5000
const accountColumns = [{ key: 'username', label: 'ชื่อผู้ใช้', kind: 'text' }, { key: 'role', label: 'บทบาท', kind: 'text' }]
const access = ref('loading') // loading | owner | hidden | not-configured
const dialogKind = ref('')
const run = ref(null)
const runError = ref('')
const backup = ref(false)
let poll = null

const mode = computed(() => auth.systemMode)
const label = computed(() => modeLabels(mode.value))
const active = computed(() => run.value && !runFinished(run.value))
const steps = computed(() => (run.value ? progressSteps(run.value.kind, backup.value || run.value.backupUri !== '') : []))
const at = computed(() => Math.max(0, steps.value.indexOf(run.value?.status === 'DONE' ? 'DONE' : run.value?.phase)))

async function load() {
  try { await props.repository.ownerEmail(); access.value = 'owner'; emit('access', 'owner') }
  catch (error) { access.value = error?.code === 'LIFECYCLE_NOT_CONFIGURED' ? 'not-configured' : 'hidden'; emit('access', access.value); if (!props.systemAdmin) return }
  const saved = readSaved()
  if (saved) { backup.value = saved.backup === true; await follow(saved.runId) }
}
function readSaved() { try { return JSON.parse(localStorage.getItem(RUN_KEY) || 'null') } catch { return null } }
async function follow(runId) {
  clearTimeout(poll)
  try {
    run.value = await props.repository.status({ runId }); runError.value = ''
    if (runFinished(run.value)) { auth.loadSystemMode(); emit('finished', run.value); return }
  } catch (error) {
    runError.value = error?.code || 'UNEXPECTED_ERROR'
    // FORBIDDEN: an Init run, which only the data owner follows (VC-ADR-079)
    if (['NOT_FOUND', 'FORBIDDEN'].includes(error?.code)) { localStorage.removeItem(RUN_KEY); run.value = null; runError.value = ''; return }
  }
  poll = setTimeout(() => follow(runId), POLL_MS)
}
function started({ runId, kind, backup: withBackup }) {
  backup.value = withBackup
  localStorage.setItem(RUN_KEY, JSON.stringify({ runId, kind, backup: withBackup }))
  run.value = { runId, kind, status: 'QUEUED', phase: 'QUEUED', demoAccounts: [], deleted: 0, seeded: {} }
  follow(runId)
}
function dismiss() { localStorage.removeItem(RUN_KEY); run.value = null }
defineExpose({ started }) // VC-ADR-078 PR 5: a whole-system restore started from the backup card is followed here
const preSet = computed(() => (run.value?.backupUri || '').replace(/^drive:/, ''))
onMounted(load)
onBeforeUnmount(() => clearTimeout(poll))
</script>

<template>
  <section v-if="access === 'not-configured'" class="card card-border bg-base-200/60 shadow-none" data-lifecycle-off>
    <div class="card-body"><p class="text-sm">Init สำหรับนำเสนอ / ใช้งานจริง: ยังไม่ได้ตั้งผู้มีสิทธิ์ลบข้อมูลที่เซิร์ฟเวอร์</p></div>
  </section>
  <div v-if="access === 'owner' || (systemAdmin && run)" class="space-y-6" :class="{ 'mt-6': access === 'not-configured' }" data-lifecycle-panel>
    <p v-if="access === 'owner'" class="flex items-center gap-2 text-sm">สถานะระบบตอนนี้: <span class="badge" :class="label.badgeClass" data-system-mode-badge>{{ label.badge }}</span></p>

    <section v-if="run" class="card card-border bg-base-100 shadow-none" aria-labelledby="lifecycle-progress-title" data-lifecycle-progress>
      <div class="card-body gap-3">
        <h2 id="lifecycle-progress-title" class="card-title">{{ KIND_TEXT[run.kind]?.title || 'งาน Init' }}
          <span v-if="active" class="loading loading-spinner loading-sm" aria-hidden="true"></span></h2>
        <ul class="steps w-full text-xs">
          <li v-for="(p, i) in steps" :key="p" class="step" :class="{ 'step-primary': i <= at && run.status !== 'FAILED', 'step-error': run.status === 'FAILED' && i === at }">{{ PHASES[p] }}</li>
        </ul>
        <p v-if="active" role="status">กำลังทำ: {{ PHASES[run.phase] || run.phase }} — ปิดหน้านี้ได้ งานทำต่อเบื้องหลัง และจะแจ้งทางอีเมลเมื่อเสร็จ</p>
        <div v-else-if="run.status === 'DONE'" class="alert alert-success items-start" role="status" data-lifecycle-done>
          <div>
            <p v-if="run.kind === 'BACKUP'" class="font-semibold" data-backup-done>เสร็จแล้ว<template v-if="run.finishedAt"> เมื่อ {{ formatThaiDateTime(run.finishedAt) }}</template> ·
              สำรองเป็นชุด {{ backupDateText(run.setId) }}: {{ run.rows.toLocaleString('th-TH') }} แถว — ใช้ชุดนี้กู้ข้อมูลได้</p>
            <p v-else class="font-semibold">เสร็จแล้ว<template v-if="run.finishedAt"> เมื่อ {{ formatThaiDateTime(run.finishedAt) }}</template> ·
              <template v-if="run.kind === 'RESTORE'">กู้จากชุด {{ backupDateText(run.setId) }}: เขียน {{ run.put.toLocaleString('th-TH') }} แถว · </template>ลบ {{ run.deleted.toLocaleString('th-TH') }} รายการ</p>
            <p v-if="run.kind === 'RESTORE' && preSet" class="text-sm" data-restore-undo>ข้อมูลก่อนกู้อยู่ในชุด {{ backupDateText(preSet) }} — กู้ชุดนั้นเพื่อย้อนกลับ</p>
            <p v-else-if="run.backupUri && run.kind !== 'BACKUP'" class="text-sm break-all">สำรองก่อนลบ: <span class="font-mono">{{ run.backupUri }}</span> (เก็บ 90 วัน)</p>
          </div>
        </div>
        <div v-else-if="run.status === 'FAILED'" class="alert alert-error" role="alert" data-lifecycle-failed>
          <span v-if="run.kind === 'BACKUP'">สำรองข้อมูลไม่สำเร็จ<template v-if="run.error"> ({{ run.error }})</template> — ข้อมูลในระบบไม่ได้เปลี่ยน</span>
          <span v-else-if="run.kind === 'RESTORE'">กู้ไม่สำเร็จที่ขั้น {{ PHASES[run.phase] || run.phase }}<template v-if="run.error"> ({{ run.error }})</template> —
            {{ RESTORE_UNTOUCHED.includes(run.phase) ? 'ยังไม่มีการเขียนข้อมูล' : `ข้อมูลเขียนไปบางตาราง กู้ชุด ${backupDateText(preSet)} เพื่อย้อนกลับ` }}</span>
          <span v-else>ไม่สำเร็จที่ขั้น {{ PHASES[run.phase] || run.phase }}<template v-if="['CHECK', 'BACKUP', 'QUEUED', 'NOT_STARTED'].includes(run.phase)"> — ยังไม่มีการลบข้อมูล</template></span>
        </div>
        <p v-if="runError" class="text-sm text-warning">อ่านสถานะไม่ได้ชั่วคราว ({{ lifecycleError(runError) }}) กำลังลองใหม่</p>
        <div v-if="run.status === 'DONE' && run.demoAccounts.length" data-demo-accounts>
          <h3 class="mb-2 font-semibold">บัญชีตัวอย่าง (รหัสผ่านตามที่คุณตั้งตอนเริ่มงาน)</h3>
          <DataTable :columns="accountColumns" :rows="run.demoAccounts" row-key="username" label="บัญชีตัวอย่าง" />
        </div>
        <div v-if="!active" class="card-actions justify-end"><button class="btn btn-sm" type="button" @click="dismiss">ซ่อนผลงานนี้</button></div>
      </div>
    </section>

    <div v-if="access === 'owner'" class="grid gap-6 lg:grid-cols-2">
      <section v-for="kind in LIFECYCLE_KINDS" :key="kind" class="card card-border bg-base-100 shadow-none" :class="{ 'border-error/50': kind === 'PRODUCTION' }"
        :aria-labelledby="`lifecycle-${kind}-title`" :data-lifecycle-card="kind">
        <div class="card-body gap-3">
          <h2 :id="`lifecycle-${kind}-title`" class="card-title">{{ KIND_TEXT[kind].title }} <span class="badge badge-ghost font-normal">{{ KIND_TEXT[kind].uc }}</span></h2>
          <p class="text-sm text-base-content/80">{{ KIND_TEXT[kind].about }}</p>
          <p class="text-sm text-base-content/70">ยืนยัน 4 ขั้น: ตรวจสอบ → ประโยคยืนยัน + รหัสผ่าน → รหัส 6 หลักทางอีเมล → เริ่มงาน</p>
          <div class="card-actions justify-end">
            <button class="btn" :class="kind === 'PRODUCTION' ? 'btn-error' : 'btn-primary'" type="button" :disabled="active" @click="dialogKind = kind">1. ตรวจสอบก่อน</button>
          </div>
        </div>
      </section>
    </div>
    <LifecycleInitDialog v-if="access === 'owner' && dialogKind" :open="Boolean(dialogKind)" :kind="dialogKind" :repository="repository" @close="dialogKind = ''" @started="started" />
  </div>
</template>
