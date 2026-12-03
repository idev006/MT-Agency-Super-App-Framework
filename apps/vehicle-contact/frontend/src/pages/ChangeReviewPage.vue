<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { changeReviewRepositoryKey } from '../application/vehicles/change-review-port.js'
import { vehicleDetailRepositoryKey } from '../application/vehicles/vehicle-detail-port.js'
import ConfirmDialog from '../components/common/ConfirmDialog.vue'
import EntityDrawer from '../components/common/EntityDrawer.vue'
import { useDetailQuery } from '../features/common/useDetailQuery.js'
import PaginationControl from '../components/common/PaginationControl.vue'
import OperationalContextStrip from '../components/page/OperationalContextStrip.vue'
import PageTemplateComponent from '../components/page/PageTemplateComponent.vue'
import { formatBangkokDateTime } from '../domain/time/bangkok-date-time.js'
import { useChangeReview } from '../features/vehicle-changes/useChangeReview.js'
import { provinceLabel } from '../domain/reference/provinces.js'
import { formatThaiPhone } from '../domain/reference/vehicle-presentation.js'
import { REJECT_REASONS, rejectReasonLabel } from '../domain/review/reject-reasons.js'
import { useSessionStore } from '../stores/session.js'

const auth = useSessionStore()
const { roles, permissions, session, transport } = storeToRefs(auth)
const work = useChangeReview({
  repository: inject(changeReviewRepositoryKey),
  detailRepository: inject(vehicleDetailRepositoryKey),
  permissions,
})
const pendingDecision = ref(null)
const copied = ref(false)
const showValue = (field, value) => (field === 'contactPhone' ? formatThaiPhone(value) : value)
const detailTitle = computed(() => (work.currentVehicle.value?.plate ? `คำขอเปลี่ยนแปลง ${work.currentVehicle.value.plate}` : 'รายละเอียดคำขอเปลี่ยนแปลง'))
const deltaCount = computed(() => Object.keys(work.selected.value?.proposedDelta || {}).length)

function shortId(value) {
  return typeof value === 'string' && value.length > 8 ? `${value.slice(0, 8)}…` : value
}

async function copyRequestId() {
  if (!work.selected.value) return
  try {
    await navigator.clipboard.writeText(work.selected.value.requestId)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch { /* clipboard unavailable; full id remains selectable via title */ }
}

// the open request is in the URL (?change=…): the phone's Back button closes the full-screen detail
const detail = useDetailQuery('change')
function openDetail(item) { detail.open(item.requestId); work.inspect(item) }
function closeDetail() { if (detail.id.value) detail.close(); else work.clearSelection() }
watch(detail.id, (id) => { if (!id && (work.selected.value || work.phase.value === 'loading-detail')) work.clearSelection() })
watch(() => work.selected.value, (sel) => { if (!sel && work.phase.value !== 'loading-detail') detail.close() })
onMounted(() => { detail.close(); work.load() })

function requestDecision(decision) {
  if (!work.selected.value) return
  pendingDecision.value = { requestId: work.selected.value.requestId, decision }
}

async function confirmDecision() {
  const pending = pendingDecision.value
  pendingDecision.value = null
  if (!pending) return
  await work.review({ ...pending, reason: pending.decision === 'REJECT' ? rejectReason.value : '' })
  rejectReason.value = ''
}
// UAT F4: a reject needs a reason code
const rejectReason = ref('')
</script>

<template>
  <PageTemplateComponent eyebrow="งานตรวจสอบ" title="ตรวจสอบคำขอเปลี่ยนแปลง" description="เปรียบเทียบข้อมูลปัจจุบันกับค่าที่เสนอ ก่อนอนุมัติให้ปรับปรุงยานพาหนะและผู้ประสานงาน">
    <template #breadcrumbs><RouterLink class="link" :to="{ name: 'dashboard' }">ภาพรวม</RouterLink><span> / ตรวจสอบคำขอเปลี่ยนแปลง</span></template>
    <template #context><OperationalContextStrip :roles="roles" :transport="transport" :expires-at="session?.expiresAt" /></template>

    <div v-if="work.phase.value === 'loading'" class="flex min-h-32 items-center justify-center" role="status"><span class="loading loading-spinner"></span><span class="sr-only">กำลังโหลดรายการ</span></div>
    <div v-else-if="work.phase.value === 'forbidden'" class="alert alert-warning">เซสชันนี้ไม่มีสิทธิ์ตรวจสอบคำขอเปลี่ยนแปลง</div>
    <div v-else-if="work.phase.value === 'unauthenticated'" class="alert alert-warning">เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง</div>
    <div v-else-if="work.phase.value === 'error'" class="alert alert-error"><span>โหลดรายการไม่สำเร็จ ({{ work.failure.value?.code }})</span><button class="btn btn-sm" type="button" @click="work.load">ลองอีกครั้ง</button></div>
    <div v-else-if="work.phase.value === 'empty'" class="alert alert-info">ไม่มีคำขอเปลี่ยนแปลงที่รอตรวจสอบ</div>

    <template v-else>
      <section aria-labelledby="change-queue-title">
        <h2 id="change-queue-title" class="mb-3 text-xl font-semibold">รายการรอตรวจสอบ</h2>
        <ul class="list rounded-box border border-base-300 bg-base-100">
          <li v-for="item in work.changes.value" :key="item.requestId" class="list-row grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div class="min-w-0"><strong class="block truncate"><template v-if="item.plate"><span data-queue-plate>{{ item.plate }}</span> <span class="font-normal text-base-content/80">{{ provinceLabel(item.provinceCode) || item.provinceCode }}</span></template><template v-else>คำขอ <span class="font-mono" :title="item.requestId">{{ shortId(item.requestId) }}</span></template></strong><p class="mt-1 text-sm text-base-content/80">ส่งเมื่อ {{ formatBangkokDateTime(item.submittedAt, '-') }}</p></div>
            <button class="btn btn-sm" type="button" @click="openDetail(item)">ตรวจรายละเอียด</button>
          </li>
        </ul>
        <PaginationControl class="mt-4" :page="work.page.value" :page-size="work.pageSize.value" :total-items="work.pagination.value.total" :disabled="work.phase.value === 'loading'" label="แบ่งหน้าคำขอเปลี่ยนแปลง" @update:page="work.changePage" @update:page-size="work.changePageSize" />
      </section>

      <!-- owner 2026-12-03: the detail opens full screen over the list (EntityDrawer), not below it on a phone -->
      <EntityDrawer :open="work.phase.value === 'loading-detail' || Boolean(work.selected.value)" :title="detailTitle" @close="closeDetail">
        <section class="rounded-box border border-base-300 bg-base-100 p-5 sm:p-6" aria-labelledby="change-detail-title">
          <div v-if="work.actionPhase.value === 'uncertain'" class="alert alert-warning mb-4" role="alert"><div><p class="font-semibold">ไม่ทราบผลแน่ชัด (การเชื่อมต่อขาดระหว่างบันทึก)</p><p class="text-sm">ห้ามกดอนุมัติหรือปฏิเสธซ้ำทันที กด “ตรวจสถานะคำขอ” เพื่ออ่านคิวล่าสุดจากระบบก่อน</p><p v-if="work.outcome.value === 'still-pending'" class="mt-1 text-sm font-semibold">คำขอยังรอตรวจ — ยังไม่ถูกบันทึกผล ตัดสินใจใหม่ได้</p><p v-else-if="work.outcome.value === 'unknown'" class="mt-1 text-sm font-semibold">ไม่พบคำขอในหน้านี้ แต่คิวมีหลายหน้า — ตรวจหน้าอื่นก่อนตัดสินใจ</p></div><button class="btn btn-sm" type="button" @click="work.checkOutcome">ตรวจสถานะคำขอ</button></div>
          <div v-else-if="work.actionPhase.value === 'error'" class="alert alert-error mb-4">บันทึกผลไม่สำเร็จ ({{ work.failure.value?.code }})</div>
          <div v-if="work.phase.value === 'loading-detail'" class="flex min-h-48 items-center justify-center" role="status"><span class="loading loading-spinner"></span><span class="sr-only">กำลังโหลดรายละเอียด</span></div>
          <template v-else>
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-2 text-sm text-base-content/80">
                  <span>คำขอ <span class="font-mono" :title="work.selected.value.requestId">{{ shortId(work.selected.value.requestId) }}</span></span>
                  <button class="btn btn-ghost btn-sm" type="button" @click="copyRequestId">{{ copied ? 'คัดลอกแล้ว' : 'คัดลอกเลขเต็ม' }}</button>
                  <span class="badge badge-warning">รอตรวจ</span>
                </p>
                <h2 id="change-detail-title" class="mt-1 text-2xl font-semibold"><template v-if="work.currentVehicle.value">{{ work.currentVehicle.value.plate }} · {{ provinceLabel(work.currentVehicle.value.province) || work.currentVehicle.value.province }}</template><template v-else>ยานพาหนะ <span class="font-mono">{{ shortId(work.selected.value.vehicleId) }}</span></template></h2>
                <p class="mt-1 text-sm text-base-content/80">ส่งเมื่อ {{ formatBangkokDateTime(work.selected.value.submittedAt, '-') }} · เสนอเปลี่ยน {{ deltaCount }} รายการ</p>
              </div>
            </div>

            <div v-if="work.currentVehicle.value" class="mt-4 rounded-box border border-base-300 bg-base-200 p-4">
              <p class="text-sm text-base-content/80">ข้อมูลปัจจุบัน</p>
              <p class="mt-1 font-medium">{{ work.currentVehicle.value.plate }} · {{ provinceLabel(work.currentVehicle.value.province) || work.currentVehicle.value.province }}</p>
              <p class="text-sm text-base-content/80">{{ work.currentVehicle.value.brand }} {{ work.currentVehicle.value.model }} · <span data-current-color>{{ work.currentVehicle.value.labels?.color || work.currentVehicle.value.color }}</span></p>
            </div>

            <div class="p6-table-wrap mt-5">
              <table class="p6-table" aria-label="รายการที่ขอเปลี่ยน">
                <thead><tr><th>รายการ</th><th>ค่าปัจจุบัน</th><th>ค่าที่เสนอ</th></tr></thead>
                <tbody>
                  <tr v-for="row in work.diffRows.value" :key="row.field">
                    <td class="p6-col-name">{{ row.label }}</td>
                    <td><span class="line-through decoration-2">{{ showValue(row.field, row.current) || '—' }}</span></td>
                    <td class="font-semibold">→ {{ showValue(row.field, row.proposed) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="mt-2 text-xs text-base-content/80">ค่าปัจจุบันจากระบบ ตามสิทธิ์ของเซสชัน การอนุมัติจะปรับปรุงยานพาหนะและผู้ประสานงานหลักทันที</p>

            <div class="sticky bottom-0 z-10 mt-5 flex flex-col-reverse gap-3 border-t border-base-300 bg-base-100 py-3 sm:static sm:flex-row sm:justify-end sm:border-0 sm:py-0"><label class="flex min-w-0 items-center gap-2 sm:mr-auto"><span class="label-text whitespace-nowrap text-sm">เหตุผลถ้าปฏิเสธ</span><select v-model="rejectReason" class="select select-bordered select-sm min-h-11 min-w-0" data-reject-reason><option value="">เลือกเหตุผล</option><option v-for="r in REJECT_REASONS" :key="r.code" :value="r.code">{{ r.label }}</option></select></label><button class="btn" type="button" :disabled="!rejectReason" @click="requestDecision('REJECT')">ปฏิเสธคำขอ</button><button class="btn btn-primary" type="button" @click="requestDecision('APPROVE')">อนุมัติการเปลี่ยนแปลง</button></div>
          </template>
        </section>
      </EntityDrawer>
    </template>

    <div v-if="work.actionPhase.value === 'uncertain'" class="alert alert-warning mt-5" role="alert"><div><p class="font-semibold">ไม่ทราบผลแน่ชัด (การเชื่อมต่อขาดระหว่างบันทึก)</p><p class="text-sm">ห้ามกดอนุมัติหรือปฏิเสธซ้ำทันที กด “ตรวจสถานะคำขอ” เพื่ออ่านคิวล่าสุดจากระบบก่อน</p><p v-if="work.outcome.value === 'still-pending'" class="mt-1 text-sm font-semibold">คำขอยังรอตรวจ — ยังไม่ถูกบันทึกผล ตัดสินใจใหม่ได้</p><p v-else-if="work.outcome.value === 'unknown'" class="mt-1 text-sm font-semibold">ไม่พบคำขอในหน้านี้ แต่คิวมีหลายหน้า — ตรวจหน้าอื่นก่อนตัดสินใจ</p></div><button class="btn btn-sm" type="button" @click="work.checkOutcome">ตรวจสถานะคำขอ</button></div>
    <div v-else-if="work.outcome.value === 'decided'" class="alert alert-success mt-5" role="status">คำขอไม่อยู่ในคิวรอแล้ว — ระบบบันทึกผลการตัดสินใจไปแล้ว</div>
    <div v-else-if="work.actionPhase.value === 'error'" class="alert alert-error mt-5">บันทึกผลไม่สำเร็จ ({{ work.failure.value?.code }})</div>
  </PageTemplateComponent>

  <ConfirmDialog :open="Boolean(pendingDecision)" :title="pendingDecision?.decision === 'APPROVE' ? 'อนุมัติการเปลี่ยนแปลงหรือไม่' : 'ปฏิเสธคำขอหรือไม่'" :message="pendingDecision?.decision === 'APPROVE' ? 'ระบบจะปรับปรุงข้อมูลยานพาหนะและผู้ประสานงานหลักตามค่าที่เสนอทันที' : `เหตุผล: ${rejectReasonLabel(rejectReason)} — คำขอนี้จะถูกปฏิเสธและไม่สามารถอนุมัติซ้ำจากคิวเดิมได้`" :confirm-label="pendingDecision?.decision === 'APPROVE' ? 'ยืนยันการอนุมัติ' : 'ยืนยันการปฏิเสธ'" :busy="work.actionPhase.value === 'submitting'" @cancel="pendingDecision = null" @confirm="confirmDecision" />
</template>