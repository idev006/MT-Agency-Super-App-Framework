<script setup>
import { computed, inject, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { registrationReviewRepositoryKey } from '../application/registrations/registration-review-port.js'
import ConfirmDialog from '../components/common/ConfirmDialog.vue'
import EntityDrawer from '../components/common/EntityDrawer.vue'
import { useDetailQuery } from '../features/common/useDetailQuery.js'
import PaginationControl from '../components/common/PaginationControl.vue'
import OperationalContextStrip from '../components/page/OperationalContextStrip.vue'
import PageTemplateComponent from '../components/page/PageTemplateComponent.vue'
import { formatBangkokDateTime } from '../domain/time/bangkok-date-time.js'
import { useRegistrationReview } from '../features/registrations/useRegistrationReview.js'
import { provinceLabel } from '../domain/reference/provinces.js'
import { formatThaiPhone, photoSlotLabel } from '../domain/reference/vehicle-presentation.js'
import { useRegistrationReferenceStore } from '../stores/registration-reference.js'
import { useSessionStore } from '../stores/session.js'
import { useOneTimeSecretGuard } from '../features/common/useOneTimeSecretGuard.js'
import VehicleQrImage from '../features/qr-governance/components/VehicleQrImage.vue'
import { REJECT_REASONS, rejectReasonLabel } from '../domain/review/reject-reasons.js'

const auth = useSessionStore()
const { roles, permissions, session, transport } = storeToRefs(auth)
const work = useRegistrationReview({ repository: inject(registrationReviewRepositoryKey), permissions })
const searchText = ref('') // MASTER_PLAN phase 1.2: the text in the box; applied on submit
const pendingDecision = ref(null)
const platePhotoVerified = ref(false)
const rejectReason = ref('') // UAT F4: a reject needs a reason code
// VC-ADR-038 (workflow A): the reviewer confirms or changes the declared person type — it sets the sticker colour.
const stickerChoice = ref('')
const stickerChoices = computed(() => work.selected.value?.stickerCategories || [])
const chosenSticker = computed(() => stickerChoices.value.find((c) => c.code === stickerChoice.value) || null)
watch(() => work.selected.value?.requestId, () => {
  const declared = work.selected.value?.application?.stickerCategory || ''
  stickerChoice.value = stickerChoices.value.some((c) => c.code === declared) ? declared : ''
}, { immediate: true })
const canApprove = computed(() => platePhotoVerified.value && (!stickerChoices.value.length || Boolean(chosenSticker.value)))
const copied = ref(false)
const qrCopied = ref(false)
const { lists } = storeToRefs(useRegistrationReferenceStore())
const application = computed(() => work.selected.value?.application || {})
const detailTitle = computed(() => (application.value.plate ? `คำขอลงทะเบียน ${application.value.plate}` : 'รายละเอียดคำขอลงทะเบียน'))

// R5: reviewers read Thai labels, not reference codes; the code stays in the tooltip.
function labelOf(key, code) {
  return lists.value?.[key]?.find((item) => item.code === code)?.label || code || '—'
}
function waitingFor(value) {
  const ms = Date.now() - Date.parse(value)
  if (!Number.isFinite(ms) || ms < 0) return ''
  const hours = Math.floor(ms / 3_600_000)
  return hours >= 24 ? `รอ ${Math.floor(hours / 24)} วัน` : hours >= 1 ? `รอ ${hours} ชม.` : 'เพิ่งส่ง'
}
async function copyQrToken() {
  try { await navigator.clipboard.writeText(work.oneTimeQr.value.token); qrCopied.value = true } catch { /* token stays selectable */ }
}

const detailPhotos = computed(() => work.selected.value?.application?.photos || [])
const activePhotoState = computed(() => work.photoStates.value[work.activePhotoId.value] || null)
const activeSlot = computed(() => detailPhotos.value.find((photo) => photo.photoId === work.activePhotoId.value)?.slot || '')

function shortId(value) {
  return typeof value === 'string' && value.length > 8 ? `${value.slice(0, 8)}…` : value
}

const slotLabel = photoSlotLabel

async function copyRequestId() {
  if (!work.selected.value) return
  try {
    await navigator.clipboard.writeText(work.selected.value.requestId)
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  } catch { /* clipboard unavailable; full id remains selectable via title */ }
}

// the open request is in the URL (?request=…): the phone's Back button closes the full-screen detail
const detail = useDetailQuery('request')
function openDetail(item) { detail.open(item.requestId); work.inspect(item.requestId) }
function closeDetail() { if (detail.id.value) detail.close(); else work.clearSelection() }
watch(detail.id, (id) => { if (!id && (work.selected.value || work.phase.value === 'loading-detail')) work.clearSelection() })
watch(() => work.selected.value, (sel) => { if (!sel && work.phase.value !== 'loading-detail') detail.close() })
onMounted(() => { detail.close(); work.load() })
useOneTimeSecretGuard(work.oneTimeQr)

function requestDecision(decision) {
  if (!work.selected.value) return
  pendingDecision.value = { requestId: work.selected.value.requestId, decision }
}

async function confirmDecision() {
  const pending = pendingDecision.value
  pendingDecision.value = null
  if (!pending) return
  await work.review({ ...pending, platePhotoVerified: pending.decision === 'APPROVE' && platePhotoVerified.value, stickerCategory: pending.decision === 'APPROVE' ? stickerChoice.value : '', reason: pending.decision === 'REJECT' ? rejectReason.value : '' })
  platePhotoVerified.value = false
  rejectReason.value = ''
}
</script>

<template>
  <PageTemplateComponent eyebrow="งานตรวจสอบ" title="ตรวจสอบการลงทะเบียน" description="พิจารณาคำขอลงทะเบียนจากหลักฐานที่ส่งมา ก่อนอนุมัติให้สร้างข้อมูลยานพาหนะและ QR">
    <template #breadcrumbs><RouterLink class="link" :to="{ name: 'dashboard' }">ภาพรวม</RouterLink><span> / ตรวจสอบการลงทะเบียน</span></template>
    <template #context><OperationalContextStrip :roles="roles" :transport="transport" :expires-at="session?.expiresAt" /></template>

    <div v-if="work.oneTimeQr.value" class="alert alert-success mb-3 items-start py-2" role="status">
      <div class="min-w-0"><strong>อนุมัติแล้ว — คัดลอกรหัส QR ไปพิมพ์สติกเกอร์ตอนนี้</strong><p class="mt-1 break-all font-mono text-sm">{{ work.oneTimeQr.value.token }}</p><VehicleQrImage :token="work.oneTimeQr.value.token" /><p class="mt-1 text-sm">ระบบแสดงค่านี้ครั้งเดียวและไม่บันทึกใน browser (ถ้าพลาด ให้ผู้ดูแลออก QR ใหม่ที่หน้า “จัดการ QR”)</p></div>
      <div class="flex gap-2"><button class="btn btn-sm" type="button" @click="copyQrToken">{{ qrCopied ? 'คัดลอกแล้ว' : 'คัดลอก' }}</button><button class="btn btn-sm" type="button" @click="work.clearOneTimeQr(); qrCopied = false">ปิด</button></div>
    </div>

    <form v-if="work.canReview.value" class="mb-3 flex flex-wrap items-end gap-2" role="search" aria-label="ค้นหาคำขอที่รอตรวจ" data-queue-search @submit.prevent="work.applySearch(searchText)">
      <label class="field-stack min-w-0 flex-1 sm:max-w-sm"><span class="label-text font-semibold">ค้นหาด้วยเลขรับคำขอหรือทะเบียน</span>
        <input v-model="searchText" class="input input-bordered w-full" type="search" maxlength="24" autocomplete="off" placeholder="เช่น P6-9KWE-2T หรือ 9471" data-queue-search-input /></label>
      <button class="btn btn-primary" type="submit" :disabled="work.phase.value === 'loading'">ค้นหา</button>
      <button v-if="work.searching.value" class="btn btn-ghost" type="button" @click="searchText = ''; work.clearSearch()">ล้างการค้นหา</button>
      <p v-if="work.searching.value" class="w-full text-sm text-base-content/80" data-queue-search-mode>{{ work.query.value.receiptCode ? 'ค้นด้วยเลขรับคำขอ ' + work.query.value.receiptCode : 'ค้นทะเบียนที่มี “' + work.query.value.plate + '”' }}</p>
      <p v-if="work.truncated.value" class="alert alert-warning w-full py-2 text-sm" role="status">คิวยาวเกิน 500 รายการ ผลค้นหาทะเบียนอาจไม่ครบ — ค้นด้วยเลขรับคำขอจะตรงที่สุด</p>
    </form>
    <div v-if="work.phase.value === 'loading'" class="flex min-h-24 items-center justify-center" role="status"><span class="loading loading-spinner"></span><span class="sr-only">กำลังโหลดรายการ</span></div>
    <div v-else-if="work.phase.value === 'forbidden'" class="alert alert-warning py-2">เซสชันนี้ไม่มีสิทธิ์ตรวจสอบการลงทะเบียน</div>
    <div v-else-if="work.phase.value === 'unauthenticated'" class="alert alert-warning py-2">เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง</div>
    <div v-else-if="work.phase.value === 'error'" class="alert alert-error py-2"><span>โหลดรายการไม่สำเร็จ ({{ work.failure.value?.code }})</span><button class="btn btn-sm" type="button" @click="work.load">ลองอีกครั้ง</button></div>
    <div v-else-if="work.phase.value === 'empty' && work.searching.value" class="alert alert-info py-2" data-queue-search-empty>ไม่พบคำขอที่รอตรวจตามที่ค้นหา — ถ้าคำขอถูกตรวจไปแล้ว ให้ตรวจสถานะด้วยเลขรับคำขอ + เบอร์โทร 4 ตัวท้ายที่หน้า “ตรวจสถานะคำขอ” (SOP-PUB-01)</div>
    <div v-else-if="work.phase.value === 'empty'" class="alert alert-info py-2">ไม่มีคำขอลงทะเบียนที่รอตรวจสอบ — คิวนี้แสดงเฉพาะคำขอสถานะ “รอตรวจ” คำขอที่อนุมัติหรือปฏิเสธแล้วจะไม่ปรากฏที่นี่</div>

    <template v-else>
      <section aria-labelledby="registration-queue-title">
        <h2 id="registration-queue-title" class="mb-2 text-base font-semibold">รายการรอตรวจสอบ</h2>
        <ul class="list rounded-box border border-base-300 bg-base-100 [&>li]:py-2">
          <li v-for="item in work.registrations.value" :key="item.requestId" class="list-row grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div class="min-w-0"><strong class="block truncate"><template v-if="item.plate"><span data-queue-plate>{{ item.plate }}</span> <span class="font-normal text-base-content/80">{{ provinceLabel(item.provinceCode) || item.provinceCode }}</span></template><template v-else>คำขอ <span class="font-mono" :title="item.requestId">{{ shortId(item.requestId) }}</span></template></strong><p class="mt-0.5 text-sm text-base-content/80">ส่งเมื่อ {{ formatBangkokDateTime(item.submittedAt, '-') }} <span class="badge badge-ghost badge-sm">{{ waitingFor(item.submittedAt) }}</span> <span v-if="item.source === 'PUBLIC'" class="badge badge-info badge-sm" data-queue-public>ประชาชนยื่นเอง</span> <span v-if="item.possibleDuplicate" class="badge badge-warning badge-sm" data-queue-duplicate>อาจซ้ำ: มีทะเบียนนี้ในระบบแล้ว</span></p></div>
            <button class="btn btn-sm" type="button" @click="openDetail(item)">ตรวจรายละเอียด</button>
          </li>
        </ul>
        <PaginationControl class="mt-3" :page="work.page.value" :page-size="work.pageSize.value" :total-items="work.pagination.value.total" :disabled="work.phase.value === 'loading'" label="แบ่งหน้าคำขอลงทะเบียน" @update:page="work.changePage" @update:page-size="work.changePageSize" />
      </section>

      <!-- owner 2026-12-03: the detail opens full screen over the list (EntityDrawer), not below it on a phone -->
      <EntityDrawer :open="work.phase.value === 'loading-detail' || Boolean(work.selected.value)" :title="detailTitle" close-label="กลับไปรายการ" @close="closeDetail">
        <section class="rounded-box border border-base-300 bg-base-100 p-3 sm:p-4" aria-labelledby="registration-detail-title">
          <div v-if="work.actionPhase.value === 'uncertain'" class="alert alert-warning mb-3" role="alert"><div><p class="font-semibold">ไม่ทราบผลแน่ชัด (การเชื่อมต่อขาดระหว่างบันทึก)</p><p class="text-sm">กด “ส่งการตัดสินใจเดิมซ้ำ” ได้อย่างปลอดภัย ถ้าบันทึกไปแล้ว ระบบจะคืนผลเดิม (รวม QR เดิม) และไม่สร้างซ้ำ ห้ามเปลี่ยนเป็นการตัดสินใจอื่น</p></div><button class="btn btn-sm" type="button" @click="work.resendDecision">ส่งการตัดสินใจเดิมซ้ำ ({{ work.lastDecision.value?.decision === 'APPROVE' ? 'อนุมัติ' : 'ปฏิเสธ' }})</button></div>
          <div v-else-if="work.actionPhase.value === 'error'" class="alert alert-error mb-3">บันทึกผลไม่สำเร็จ ({{ work.failure.value?.code }})</div>
          <div v-if="work.phase.value === 'loading-detail'" class="flex min-h-32 items-center justify-center" role="status"><span class="loading loading-spinner"></span><span class="sr-only">กำลังโหลดรายละเอียด</span></div>
          <template v-else>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="flex flex-wrap items-center gap-1.5 text-sm text-base-content/80">
                  <span>คำขอ <span class="font-mono" :title="work.selected.value.requestId">{{ shortId(work.selected.value.requestId) }}</span></span>
                  <button class="btn btn-ghost btn-sm" type="button" @click="copyRequestId">{{ copied ? 'คัดลอกแล้ว' : 'คัดลอกเลขเต็ม' }}</button>
                  <span class="badge badge-warning badge-sm">{{ work.selected.value.status === 'PENDING_APPROVAL' ? 'รอตรวจ' : work.selected.value.status }}</span>
                </p>
                <h2 id="registration-detail-title" class="mt-0.5 text-lg font-semibold">{{ application.plate }} · <span :title="application.province">{{ provinceLabel(application.province) || application.province }}</span></h2>
                <p class="mt-0.5 text-sm text-base-content/80">ส่งเมื่อ {{ formatBangkokDateTime(work.selected.value.submittedAt, '-') }}</p>
              </div>
            </div>
            <dl class="mt-3 grid gap-2 sm:grid-cols-2">
              <div><dt class="text-sm text-base-content/80">ยานพาหนะ</dt><dd class="font-medium">{{ labelOf('brands', application.brand) }} {{ application.model }} · {{ labelOf('colors', application.color) }}</dd></div>
              <div><dt class="text-sm text-base-content/80">ประเภท</dt><dd class="font-medium">{{ labelOf('vehicleTypes', application.vehicleType) }} / {{ labelOf('plateTypes', application.plateType) }}</dd></div>
              <div><dt class="text-sm text-base-content/80">ผู้ประสานงาน</dt><dd class="font-medium">{{ application.contactName }} · <span class="font-mono">{{ formatThaiPhone(application.contactPhone) }}</span></dd></div>
              <div><dt class="text-sm text-base-content/80">ความสัมพันธ์</dt><dd class="font-medium">{{ labelOf('relationships', application.relationship) }}</dd></div>
            </dl>
            <div class="mt-3">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h3 class="text-sm font-semibold">หลักฐานภาพ {{ detailPhotos.length }} รายการ</h3>
                <span v-if="activeSlot" class="badge badge-ghost badge-sm">{{ slotLabel(activeSlot) }}</span>
              </div>
              <div class="mt-2 overflow-hidden rounded-box border border-base-300 bg-base-200">
                <div class="relative aspect-[4/3] w-full max-h-64">
                  <img v-if="activePhotoState?.status === 'ready'" :src="activePhotoState.dataUrl" @error="work.photoFailed(work.activePhotoId.value)" :alt="`ภาพหลักฐานยานพาหนะ ${slotLabel(activeSlot)}`" class="absolute inset-0 h-full w-full object-contain" />
                  <div v-else-if="activePhotoState?.status === 'error'" class="absolute inset-0 grid place-items-center p-4 text-center">
                    <div>
                      <p class="text-sm text-base-content/80">โหลดภาพไม่สำเร็จ ({{ activePhotoState.code }})</p>
                      <button class="btn btn-sm mt-2" type="button" @click="work.retryPhoto(work.activePhotoId.value)">ลองใหม่</button>
                    </div>
                  </div>
                  <div v-else class="absolute inset-0 grid place-items-center" role="status"><span class="loading loading-spinner loading-lg"></span><span class="sr-only">กำลังโหลดภาพหลักฐาน</span></div>
                </div>
              </div>
              <ul class="mt-2 grid grid-cols-5 gap-1.5">
                <li v-for="photo in detailPhotos" :key="photo.photoId">
                  <button type="button" class="block w-full overflow-hidden rounded-box border-2 bg-base-200"
                    :class="photo.photoId === work.activePhotoId.value ? 'border-primary' : 'border-transparent hover:border-base-300'"
                    :aria-pressed="photo.photoId === work.activePhotoId.value"
                    @click="work.selectPhoto(photo.photoId)">
                    <span class="sr-only">ดูภาพ</span>
                    <span class="relative block aspect-square w-full">
                      <img v-if="work.photoStates.value[photo.photoId]?.status === 'ready'" :src="work.photoStates.value[photo.photoId].thumbUrl || work.photoStates.value[photo.photoId].dataUrl" loading="lazy" @error="work.photoFailed(photo.photoId)" alt="" class="absolute inset-0 h-full w-full object-cover" />
                      <span v-else-if="work.photoStates.value[photo.photoId]?.status === 'error'" class="absolute inset-0 grid place-items-center text-xs text-error">ผิดพลาด</span>
                      <span v-else class="skeleton absolute inset-0"></span>
                    </span>
                    <span class="block truncate px-1 py-1 text-center text-[11px] leading-tight text-base-content/80">{{ slotLabel(photo.slot) }}</span>
                  </button>
                </li>
              </ul>
              <p class="mt-2 text-sm text-base-content/80">ภาพแสดงในหน่วยความจำเท่านั้น ไม่บันทึกลงเครื่อง และการเปิดภาพแต่ละครั้งถูกบันทึก audit</p>
            </div>
            <div v-if="stickerChoices.length" class="mt-3 rounded-box border border-base-300 p-3" data-sticker-choice>
              <label class="field-stack"><span class="label-text font-semibold">ประเภทผู้ใช้รถ (สีสติกเกอร์)</span>
                <select v-model="stickerChoice" class="select select-bordered w-full" required><option disabled value="">เลือกประเภทผู้ใช้รถ</option><option v-for="c in stickerChoices" :key="c.code" :value="c.code">{{ c.label }} — {{ c.colour }} {{ c.size }}×{{ c.size }} ซม.</option></select></label>
              <p class="mt-2 flex items-center gap-2 text-sm"><span v-if="chosenSticker" class="inline-block size-4 rounded" :style="{ background: chosenSticker.hex }" aria-hidden="true"></span>
                <span>ผู้ลงทะเบียนเลือก: <strong>{{ work.selected.value?.sticker?.label || 'ไม่ได้ระบุ' }}</strong> · ต้องกำหนดก่อนอนุมัติ</span></p>
            </div>
            <label class="mt-3 flex min-h-11 cursor-pointer items-start gap-2 rounded-box border border-base-300 p-3"><input v-model="platePhotoVerified" class="checkbox checkbox-primary mt-0.5" type="checkbox" /><span><strong class="block">ตรวจสอบภาพป้ายทะเบียนแล้ว</strong><small class="text-base-content/80">ต้องยืนยันก่อนอนุมัติ ระบบจะสร้างยานพาหนะ ผู้ประสานงาน และ QR</small></span></label>
            <div class="sticky bottom-0 z-10 mt-3 flex flex-col-reverse gap-2 border-t border-base-300 bg-base-100 py-2 sm:static sm:flex-row sm:justify-end sm:border-0 sm:py-0"><label class="flex min-w-0 items-center gap-2 sm:mr-auto"><span class="label-text whitespace-nowrap text-sm">เหตุผลถ้าปฏิเสธ</span><select v-model="rejectReason" class="select select-bordered select-sm min-h-11 min-w-0" data-reject-reason><option value="">เลือกเหตุผล</option><option v-for="r in REJECT_REASONS" :key="r.code" :value="r.code">{{ r.label }}</option></select></label><button class="btn" type="button" :disabled="!rejectReason" @click="requestDecision('REJECT')">ปฏิเสธคำขอ</button><button class="btn btn-primary" type="button" :disabled="!canApprove" @click="requestDecision('APPROVE')">อนุมัติการลงทะเบียน</button></div>
          </template>
        </section>
      </EntityDrawer>
    </template>

    <template v-if="!work.selected.value">
      <div v-if="work.actionPhase.value === 'uncertain'" class="alert alert-warning mt-3" role="alert"><div><p class="font-semibold">ไม่ทราบผลแน่ชัด (การเชื่อมต่อขาดระหว่างบันทึก)</p><p class="text-sm">กด “ส่งการตัดสินใจเดิมซ้ำ” ได้อย่างปลอดภัย ถ้าบันทึกไปแล้ว ระบบจะคืนผลเดิม (รวม QR เดิม) และไม่สร้างซ้ำ ห้ามเปลี่ยนเป็นการตัดสินใจอื่น</p></div><button class="btn btn-sm" type="button" @click="work.resendDecision">ส่งการตัดสินใจเดิมซ้ำ ({{ work.lastDecision.value?.decision === 'APPROVE' ? 'อนุมัติ' : 'ปฏิเสธ' }})</button></div>
      <div v-else-if="work.actionPhase.value === 'error'" class="alert alert-error mt-3">บันทึกผลไม่สำเร็จ ({{ work.failure.value?.code }})</div>
    </template>
  </PageTemplateComponent>

  <ConfirmDialog :open="Boolean(pendingDecision)" :title="pendingDecision?.decision === 'APPROVE' ? 'อนุมัติการลงทะเบียนหรือไม่' : 'ปฏิเสธคำขอหรือไม่'" :message="pendingDecision?.decision === 'APPROVE' ? 'ระบบจะสร้างข้อมูลยานพาหนะ ผู้ประสานงาน ภาพ และ QR จากคำขอนี้' : `เหตุผล: ${rejectReasonLabel(rejectReason)} — คำขอนี้จะถูกปฏิเสธและไม่สามารถอนุมัติซ้ำจากคิวเดิมได้`" :confirm-label="pendingDecision?.decision === 'APPROVE' ? 'ยืนยันการอนุมัติ' : 'ยืนยันการปฏิเสธ'" :busy="work.actionPhase.value === 'submitting'" @cancel="pendingDecision = null" @confirm="confirmDecision" />
</template>
