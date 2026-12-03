<script setup>
import { computed, ref } from 'vue'
import { RESTORE_ACTIONS, RESTORE_MAX_IDS, backupErrorText } from '../../../domain/settings/backup-review.js'

// VC-ADR-078 PR 4 (UC-ADMIN-09): put chosen rows of one table back from the set — the ids come from the compare result
// (gone now / changed now). "ดูแผนกู้" is read only; "กู้" needs the password and writes everything in one commit with an
// audit row per row. A restore never deletes; a vehicle brings its contacts, QR and photo rows from the same set.
const props = defineProps({ repository: { type: Object, required: true }, date: { type: String, required: true }, result: { type: Object, required: true } })
const emit = defineEmits(['restored', 'close'])
const candidates = computed(() => [...props.result.samples.missingNow.map((id) => ({ id, kind: 'หายไป' })),
  ...props.result.samples.changed.map((id) => ({ id, kind: 'เปลี่ยน' }))])
const chosen = ref([])
const plan = ref(null)
const password = ref('')
const busy = ref(false)
const error = ref('')
const done = ref(null)
const actionText = (a) => RESTORE_ACTIONS[a] || a
const canRestore = computed(() => plan.value && plan.value.writes > 0 && !plan.value.conflicts && password.value && !busy.value)

function toggled() { plan.value = null; done.value = null; error.value = '' }
async function preview() {
  busy.value = true; error.value = ''; plan.value = null
  try { plan.value = await props.repository.restorePreview({ date: props.date, table: props.result.table, ids: [...chosen.value] }) }
  catch (e) { error.value = backupErrorText(e?.code) }
  finally { busy.value = false }
}
async function restore() {
  if (!canRestore.value) return
  busy.value = true; error.value = ''
  try {
    done.value = await props.repository.restoreRows({ date: props.date, table: props.result.table, ids: [...chosen.value], planDigest: plan.value.planDigest, password: password.value })
    plan.value = null; chosen.value = []
    emit('restored', props.result.table)
  } catch (e) { error.value = backupErrorText(e?.code); if (e?.code === 'RESTORE_PLAN_STALE') plan.value = null }
  finally { password.value = ''; busy.value = false }
}
</script>

<template>
  <section class="rounded-box border border-warning/50 bg-base-200 p-4" :aria-label="`กู้แถวของ ${result.table}`">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-semibold">กู้แถวของ <code>{{ result.table }}</code> จากชุดนี้</h3>
      <button class="btn btn-ghost btn-sm min-h-11" type="button" @click="emit('close')">ปิด</button>
    </div>
    <p class="mt-1 text-sm text-base-content/70">เลือกได้ไม่เกิน {{ RESTORE_MAX_IDS }} แถว · ไม่มีการลบแถวใด · รถจะกู้ผู้ติดต่อ QR และแถวรูปของคันนั้นจากชุดเดียวกันด้วย (ไฟล์รูปไม่ได้กู้)</p>
    <p v-if="!candidates.length" class="mt-3 text-sm">ตารางนี้ไม่มีแถวที่หายไปหรือเปลี่ยน</p>
    <fieldset v-else class="mt-3 grid gap-1 sm:grid-cols-2">
      <legend class="sr-only">แถวที่จะกู้</legend>
      <label v-for="c in candidates" :key="c.id" class="flex min-h-11 items-center gap-2 text-sm">
        <input v-model="chosen" class="checkbox checkbox-sm" type="checkbox" :value="c.id"
          :disabled="!chosen.includes(c.id) && chosen.length >= RESTORE_MAX_IDS" @change="toggled" />
        <code class="break-all">{{ c.id }}</code><span class="badge badge-ghost badge-sm">{{ c.kind }}</span>
      </label>
    </fieldset>
    <button class="btn btn-outline mt-3 min-h-11" type="button" :disabled="!chosen.length || busy" @click="preview">ดูแผนกู้ ({{ chosen.length }} แถว)</button>
    <div v-if="error" class="alert alert-error mt-3" role="alert">{{ error }}</div>
    <div v-if="plan" class="mt-3 space-y-3">
      <div class="p6-table-wrap" tabindex="0" role="region" aria-label="แผนกู้ (เลื่อนได้)">
        <table class="p6-table" aria-label="แผนกู้">
          <thead><tr><th>ตาราง</th><th>id</th><th>จะทำ</th></tr></thead>
          <tbody>
            <tr v-for="r in plan.rows" :key="r.table + r.id">
              <td><code>{{ r.table }}</code></td><td><code class="break-all">{{ r.id }}</code></td>
              <td :class="r.conflict ? 'text-error' : ''">{{ r.conflict ? '✖ ชนกับแถวอื่นตอนนี้' : actionText(r.action) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-sm" role="status">จะเขียน {{ plan.writes }} แถว<template v-if="plan.conflicts"> · มีแถวชน {{ plan.conflicts }} แถว กู้ไม่ได้</template></p>
      <div v-if="plan.writes && !plan.conflicts" class="flex flex-wrap items-end gap-3">
        <label class="form-control">
          <span class="label-text text-sm">รหัสผ่านของคุณ (ยืนยันการกู้)</span>
          <input v-model="password" class="input input-bordered min-h-11" type="password" autocomplete="current-password" aria-label="รหัสผ่านยืนยันการกู้" />
        </label>
        <button class="btn btn-warning min-h-11" type="button" :disabled="!canRestore" @click="restore">{{ busy ? 'กำลังกู้…' : `กู้ ${plan.writes} แถว` }}</button>
      </div>
    </div>
    <div v-if="done" class="alert alert-success mt-3" role="status">กู้แล้ว {{ done.restored }} แถว (สร้างกลับ {{ done.created }} · เขียนทับ {{ done.replaced }}) · บันทึกประวัติรหัส {{ done.auditId }}</div>
  </section>
</template>
