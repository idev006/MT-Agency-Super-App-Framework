<script setup>
// Steps 2–4 of the print page: pick where to print, preview, download the app PDF, confirm printed (VC-ADR-076; split out of
// QrPrintPage.vue by VC-ADR-077, behaviour unchanged). Codes stay in memory only; the PDF links die with this panel.
import { computed, inject, onBeforeUnmount, ref } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import QrRollSheet from './QrRollSheet.vue'
import { LOGO_FILE } from '../../../domain/qr/sticker-logo.js'
import { FACE_DPI } from '../../../domain/qr/sticker-design.js'
import { layoutRoll } from '../../../domain/qr/roll-layout.js'
import { colourText, cutStepText, fileStepText, paperText, pdfFileName, profileLabel, rollText } from '../../../domain/qr/print-texts.js'
import { stickerShortCode, vehicleQrLink } from '../../../domain/qr/vehicle-qr-link.js'
import { qrGovernanceRepositoryKey } from '../../../application/qr/qr-governance-port.js'
import { rollPdfKey } from '../../../application/qr/roll-pdf-port.js'
import { provinceLabel } from '../../../domain/reference/provinces.js'
import { loadStickerFonts } from '../sticker-fonts.js'

const props = defineProps({
  results: { type: Array, required: true }, // qr.export items
  stickerPrint: { type: Object, required: true }, // VC-ADR-070: the print-shop profiles + sizes come with qr.export
})
const emit = defineEmits(['back', 'printed'])
const qrRepository = inject(qrGovernanceRepositoryKey)
const rollPdf = inject(rollPdfKey, null)

const profileId = ref(props.stickerPrint.defaultProfileId)
const profile = computed(() => props.stickerPrint.profiles.find((p) => p.id === profileId.value) || props.stickerPrint.profiles[0])
// owner 2026-11-26: the size by the vehicle user's category (or one size for all)
const sizeMode = ref('category') // category | a size from the sizes setting
const sizeOf = (x) => (sizeMode.value === 'category' ? x.sticker.size : Number(sizeMode.value))
const printable = (x) => x.status === 'READY' && Boolean(x.sticker) // VC-ADR-038: colour/size from the configured person type
const ready = computed(() => props.results.filter(printable))
const notReady = computed(() => props.results.filter((x) => !printable(x)).map((x) => (x.status === 'READY' ? { ...x, status: 'NO_STICKER_CATEGORY' } : x)))
const rollItems = computed(() => ready.value.map((x) => ({ ...x, size: sizeOf(x) })))
const roll = computed(() => layoutRoll(profile.value, rollItems.value.map((x) => ({ key: x.vehicleId, size: x.size }))))
const isSheet = computed(() => profile.value.media === 'SHEET')
const layoutText = computed(() => rollText(roll.value, profile.value))
// the screen preview: a roll shrunk to fit, a sheet near its real size
const previewScale = computed(() => Math.min(1, 240 / profile.value.rollWidthMm))
const summary = computed(() => {
  const count = {}
  for (const x of ready.value) {
    const k = `${x.sticker.colour} ${sizeOf(x)} × ${sizeOf(x)} ซม.`
    count[k] = (count[k] || 0) + 1
  }
  return Object.entries(count)
})
const STATUS_TEXT = Object.freeze({ NO_STICKER_CATEGORY: 'ยังไม่กำหนดประเภทผู้ใช้รถ (สี/ขนาดสติกเกอร์)', REISSUE_NEEDED: 'QR นี้ออกก่อนระบบเก็บรหัส ต้องออก QR ใหม่ก่อนพิมพ์', NO_ACTIVE_QR: 'ยังไม่มี QR ที่ใช้งานอยู่', VEHICLE_NOT_ACTIVE: 'รถไม่อยู่ในสถานะใช้งาน', NOT_FOUND: 'ไม่พบรถ' })

// VC-ADR-070 PR 3 / VC-ADR-076: the PDF built by the app — CMYK vectors (QR, border; the colour layer only when not flattened), the face an RGB picture (colourText), the cut line in the profile's spot colour
// (e.g. CutContour) when it has one, each face one opaque image (flatten); one file, or one per page (pagePerFile). pdf-lib
// loads on this press only. Several files: the first downloads, every file gets its own link.
const pdfPhase = ref('idle'), pdfFailure = ref(''), pdfFiles = ref([])
function dropPdfFiles() { for (const x of pdfFiles.value) URL.revokeObjectURL(x.url); pdfFiles.value = [] }
async function downloadRollPdf() {
  pdfPhase.value = 'building'; pdfFailure.value = ''
  try {
    if (!rollPdf) throw Object.assign(new Error('ROLL_PDF_NOT_AVAILABLE'), { code: 'ROLL_PDF_NOT_AVAILABLE' })
    await loadStickerFonts() // VC-ADR-075: Pridi in before the faces are drawn on a canvas
    const items = rollItems.value.map((x) => ({ ...x, provinceName: provinceLabel(x.province) || x.province, shortCode: stickerShortCode(x.qrId) }))
    const files = await rollPdf.build({ profile: profile.value, layout: roll.value, items, unitMark: 'ตำรวจภูธรภาค 6', logoUrl: props.stickerPrint.logo === 'HEADER' ? `${import.meta.env.BASE_URL}${LOGO_FILE}` : '',
      title: `P6 stickers ${profile.value.name}`, link: (token) => vehicleQrLink(token) })
    dropPdfFiles()
    pdfFiles.value = files.map((x) => ({ page: x.page, pages: x.pages, part: x.part || 'all', url: URL.createObjectURL(new Blob([x.bytes], { type: 'application/pdf' })),
      name: pdfFileName(profile.value, x) }))
    const first = pdfFiles.value[0]
    const a = Object.assign(document.createElement('a'), { href: first.url, download: first.name })
    document.body.appendChild(a); a.click(); a.remove()
    pdfPhase.value = 'idle'
    if (pdfFiles.value.length === 1) confirmPrinted.value = true // several files: the admin downloads the rest first
  } catch (error) { pdfFailure.value = error?.code || error?.message || 'PDF_FAILED'; pdfPhase.value = 'error' }
}
// VC-ADR-042: printing is confirmed by the admin (a preview or a failed print is not a print)
const confirmPrinted = ref(false), markPhase = ref('idle'), markFailure = ref('')
async function markPrinted() {
  markPhase.value = 'saving'
  try {
    const result = await qrRepository.markPrinted(ready.value.map((x) => x.vehicleId))
    markPhase.value = 'idle'; confirmPrinted.value = false
    emit('printed', result)
  } catch (error) { markPhase.value = 'error'; markFailure.value = error?.code || 'MARK_PRINTED_FAILED' }
}
onBeforeUnmount(dropPdfFiles)
</script>

<template>
  <section aria-labelledby="qr-sheet-title">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 id="qr-sheet-title" class="text-lg font-semibold">แผ่น QR พร้อมพิมพ์ {{ ready.length }} ดวง</h2>
      <div class="flex flex-wrap items-center gap-2">
        <label class="field-stack"><span class="sr-only">พิมพ์ที่</span><select v-model="profileId" class="select select-bordered select-sm max-w-xs" aria-label="พิมพ์ที่" data-print-profile @change="dropPdfFiles">
          <option v-for="p in stickerPrint.profiles" :key="p.id" :value="p.id">{{ profileLabel(p) }}</option>
        </select></label>
        <label class="field-stack"><span class="sr-only">ขนาด</span><select v-model="sizeMode" class="select select-bordered select-sm" aria-label="ขนาด" @change="dropPdfFiles">
          <option value="category">ขนาดตามประเภทผู้ใช้รถ (ตั้งได้ที่หน้าตั้งค่าระบบ)</option>
          <option v-for="n in stickerPrint.sizes" :key="n" :value="String(n)">{{ n }} × {{ n }} ซม. ทุกดวง</option>
        </select></label>
        <button class="btn btn-primary btn-sm" type="button" :disabled="!ready.length || pdfPhase === 'building' || !roll.files.length" data-roll-pdf @click="downloadRollPdf"><span v-if="pdfPhase === 'building'" class="loading loading-spinner loading-sm"></span>ดาวน์โหลดไฟล์ PDF</button>
        <button class="btn btn-sm" type="button" :disabled="!ready.length" data-confirm-printed-open @click="confirmPrinted = true">ยืนยันว่าพิมพ์แล้ว</button>
        <button class="btn btn-sm" type="button" @click="emit('back')">กลับไปเลือกรถ</button>
      </div>
    </div>
    <div v-if="notReady.length" class="alert alert-warning mb-4 items-start" role="status">
      <div><strong>{{ notReady.length }} คันพิมพ์ไม่ได้</strong>
        <ul class="mt-1 list-disc pl-5 text-sm"><li v-for="x in notReady" :key="x.vehicleId">{{ x.plate || x.vehicleId.slice(0, 8) }} — {{ STATUS_TEXT[x.status] || x.status }}<RouterLink v-if="x.status === 'REISSUE_NEEDED' || x.status === 'NO_ACTIVE_QR'" class="link ml-2" :to="{ name: 'qr-governance', query: { vehicleId: x.vehicleId } }">ไปออก QR</RouterLink><RouterLink v-else-if="x.status === 'NO_STICKER_CATEGORY'" class="link ml-2" :to="{ name: 'vehicle-maintenance', params: { vehicleId: x.vehicleId } }">กำหนดประเภท</RouterLink></li></ul>
      </div>
    </div>
    <ol class="mb-3 list-decimal space-y-1 pl-5 text-sm" data-roll-steps>
      <li>เลือก <strong>พิมพ์ที่</strong> (ร้านหรือเครื่องพิมพ์ของหน่วย ตั้งได้ที่หน้าตั้งค่าระบบ) แล้วกด <strong>ดาวน์โหลดไฟล์ PDF</strong> · {{ fileStepText(profile) }} · <span data-colour-text>{{ colourText(profile, FACE_DPI) }}</span> · พิมพ์ที่ไหนก็ได้สติกเกอร์หน้าตาเดียวกัน</li>
      <li>{{ cutStepText(profile) }}</li>
      <li data-print-100><strong>สั่งพิมพ์ที่ขนาดจริง (มาตราส่วน 100% / Actual size)</strong> อย่าเลือก "พอดีหน้า" (Fit to page) ไม่อย่างนั้นสติกเกอร์จะเล็กลง</li>
      <li v-if="pdfFiles.length > 1" data-pdf-files>ได้ {{ pdfFiles.length }} ไฟล์ (ไฟล์แรกดาวน์โหลดแล้ว): <a v-for="x in pdfFiles" :key="x.name" class="link mr-3" :href="x.url" :download="x.name" :data-pdf-file="x.part">{{ x.page ? `หน้า ${x.page}/${x.pages}` : 'ทั้งหมด' }}{{ x.part === 'print' ? ' ไฟล์พิมพ์' : x.part === 'cut' ? ' ไฟล์ตัด' : '' }}</a></li>
      <li v-if="pdfPhase === 'error'" class="text-error" role="alert">สร้างไฟล์ไม่สำเร็จ ({{ pdfFailure }}) ลองอีกครั้ง</li>
      <li>พิมพ์เสร็จ: กด <strong>ยืนยันว่าพิมพ์แล้ว</strong> รถเหล่านี้จะออกจากรายการ "ยังไม่พิมพ์"</li>
    </ol>
    <p v-if="summary.length" class="mb-3 flex flex-wrap gap-2 text-sm" data-sheet-summary><span v-for="[k, n] in summary" :key="k" class="badge badge-outline">{{ k }}: {{ n }} ดวง</span></p>
    <p v-if="ready.length" class="mb-3 text-sm" data-sheet-layout>{{ layoutText }}</p>
    <div v-if="roll.unfit.length" class="alert alert-warning mb-3" role="status">{{ roll.unfit.length }} ดวงใหญ่เกิน{{ isSheet ? 'กระดาษ' : 'ม้วนหรือความยาวต่อไฟล์' }}ของที่พิมพ์นี้ ไม่อยู่ในไฟล์</div>
    <div class="qr-print-area overflow-x-auto rounded-box bg-white p-4" tabindex="0" role="region" aria-label="ตัวอย่างแผ่นพิมพ์ (เลื่อนดูได้)">
      <QrRollSheet :items="rollItems" :profile="profile" :logo="stickerPrint.logo" :scale="previewScale" page-id="qr-roll-preview" />
    </div>
    <FormDialog :open="confirmPrinted" title="พิมพ์เรียบร้อยแล้วหรือยัง" @close="confirmPrinted = false">
      <div class="grid gap-3">
        <p>พิมพ์ครบ <strong>{{ ready.length }} คัน</strong> แล้วใช่ไหม? ระบบจะบันทึกว่าพิมพ์แล้ว และรถเหล่านี้จะไม่อยู่ในรายการ "ยังไม่พิมพ์" อีก (ถ้าออก QR ใหม่ภายหลัง จะกลับมาเป็น "ยังไม่พิมพ์" เอง)</p>
        <p v-if="markPhase === 'error'" class="text-error" role="alert">บันทึกไม่สำเร็จ ({{ markFailure }}) ลองอีกครั้ง</p>
        <div class="flex flex-wrap justify-end gap-2">
          <button class="btn" type="button" @click="confirmPrinted = false">ยังไม่ได้พิมพ์</button>
          <button class="btn btn-primary" type="button" :disabled="markPhase === 'saving'" data-confirm-printed @click="markPrinted"><span v-if="markPhase === 'saving'" class="loading loading-spinner loading-sm"></span>พิมพ์แล้ว บันทึก</button>
        </div>
      </div>
    </FormDialog>
  </section>
</template>
