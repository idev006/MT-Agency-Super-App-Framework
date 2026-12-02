<script setup>
import { computed, ref } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import { CORNERS, CUTTERS, CUTTER_LABELS, CUT_LINES, CUT_POSITIONS, LINE_STYLES, CUSTOM_SHEET_RANGES, MEDIA, ORIENTATIONS, PAPERS, PAPER_LABELS, PAPER_NAMES, PROFILES_MAX, PROFILE_RANGES, SIZE_RANGE, SIZES_MAX, applyCutter, newProfileId, profileProblems, validSizes, withPaperSize } from '../../../domain/qr/sticker-print.js'
import { borderRing, cutRect, frameRect, grownRect, outsetOf, perRow } from '../../../domain/qr/roll-layout.js'

// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ คุณและทีมงานควรออกแบบ ให้ systemadmin ตั้งค่าได้"): the sticker sizes offered and
// one profile per print shop (roll width, cut line, gap, corners, bleed, marks, length per file, price). The print page
// lets the printer pick a profile. The server checks every value again and audits the change.
// VC-ADR-076: a profile is a roll (a shop's width) or a sheet of paper A0–A5 (a shop's sheet or the office printer), with the
// edge round the file, and the cutter software (a preset fills the cut colour, opaque faces, one file per page; owner
// "เตรียมไว้ดีกว่า จะได้ไม่ต้อง build บ่อยๆ").
const props = defineProps({
  value: { type: Object, required: true }, // { sizes, profiles, defaultProfileId }
  usedSizes: { type: Array, default: () => [] }, // sizes the active person types use (cannot be removed)
  canManage: Boolean,
  phase: { type: String, default: 'idle' },
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const busy = computed(() => props.phase === 'submitting')
const CUT_TEXT = Object.freeze({ NONE: 'ไม่ใส่เส้นตัด (ร้านตัดตามขอบดำ)', MAGENTA: 'เส้นสีบานเย็น 100% (ธรรมดา)', SPOT: 'สีพิเศษ (spot colour) ตั้งชื่อได้' })
const STYLE_TEXT = Object.freeze({ SOLID: 'เส้นทึบ', DASHED: 'เส้นประ' })
const CORNER_TEXT = Object.freeze({ SQUARE: 'มุมเหลี่ยม', ROUND: 'มุมมน' })
const CUT_POS_TEXT = Object.freeze({ OUTER: 'ขอบนอกของขอบดำ', CENTER: 'กลางขอบดำ' })
const MEDIA_TEXT = Object.freeze({ ROLL: 'ม้วน (ร้านพิมพ์ม้วน)', SHEET: 'แผ่นกระดาษ A0–A5 (ร้านหรือเครื่องพิมพ์ของหน่วย)' })
const ORIENTATION_TEXT = Object.freeze({ PORTRAIT: 'แนวตั้ง', LANDSCAPE: 'แนวนอน' })
const paperName = (k) => PAPER_LABELS[k] || k
const paperOption = (k) => (PAPERS[k] ? `${paperName(k)} (${PAPERS[k][0]} × ${PAPERS[k][1]} มม.)` : `${paperName(k)} (กว้าง ${CUSTOM_SHEET_RANGES.rollWidthMm[0]}–${CUSTOM_SHEET_RANGES.rollWidthMm[1]} ยาว ${CUSTOM_SHEET_RANGES.maxLengthMm[0]}–${CUSTOM_SHEET_RANGES.maxLengthMm[1].toLocaleString('th-TH')} มม.)`)
const mediaText = (p) => (p.media === 'SHEET' ? (p.paper === 'CUSTOM' ? `กระดาษกำหนดขนาดเอง ${p.rollWidthMm} × ${p.maxLengthMm} มม.` : `กระดาษ ${paperName(p.paper)} ${ORIENTATION_TEXT[p.orientation]} (${p.rollWidthMm} × ${p.maxLengthMm} มม.)`) : `ม้วนกว้าง ${p.rollWidthMm / 10} ซม. · ยาวไม่เกิน ${p.maxLengthMm / 10} ซม. ต่อไฟล์`)
const range = (k, unit) => `${rangeOf(k)[0]}–${rangeOf(k)[1].toLocaleString('th-TH')} ${unit}`
const FIELDS = Object.freeze([
  ['rollWidthMm', 'หน้ากว้างม้วน', 'มม.'], ['maxLengthMm', 'ความยาวสูงสุดต่อไฟล์', 'มม.'], ['edgeMm', 'ขอบว่างรอบไฟล์ (เครื่องพิมพ์สำนักงานเว้นขอบราว 5–8)', 'มม.'],
  ['marginMm', 'กรอบ: margin (กรอบถึงกรอบ)', 'มม.'], ['paddingMm', 'กรอบ: padding (ขอบในกรอบถึงขอบดำ)', 'มม.'],
  ['borderMm', 'ขอบดำนอกลาย = แนวไดคัท (0 = ไม่มี)', 'มม.'], ['lineWidthPt', 'ความหนาเส้นตัด', 'pt'],
  ['frameBorderMm', 'กรอบ: ความหนาขอบ (border size)', 'มม.'], ['frameRadiusMm', 'กรอบ: มุมโค้ง (border radius)', 'มม.'],
  ['bleedMm', 'สีเลยลาย (ใช้เมื่อไม่มีขอบดำ)', 'มม.'],
])
const ROLL_ONLY = new Set(['rollWidthMm', 'maxLengthMm']) // a sheet takes its size from the paper
const fields = computed(() => FIELDS.filter(([k]) => form.value?.media !== 'SHEET' || form.value?.paper === 'CUSTOM' || !ROLL_ONLY.has(k)))
// a custom sheet's width × length: their own ranges (a press's long sheet), not a roll's
const rangeOf = (k) => (form.value?.media === 'SHEET' && form.value?.paper === 'CUSTOM' && ROLL_ONLY.has(k) ? CUSTOM_SHEET_RANGES[k] : PROFILE_RANGES[k])
const errorText = computed(() => (props.failureCode === 'INVALID_SETTING_VALUE' || props.failureCode === 'INVALID_REQUEST'
  ? 'ค่าไม่ถูกต้อง หรือเอาขนาดที่ประเภทบุคคลยังใช้อยู่ออก (เปลี่ยนขนาดของประเภทนั้นก่อน)' : `บันทึกไม่สำเร็จ${props.failureCode ? ` (${props.failureCode})` : ''}`))

// sizes
const sizeDraft = ref('')
function saveSizes(sizes) { emit('save', { ...props.value, sizes: [...sizes].sort((a, b) => a - b) }) }
const canAddSize = computed(() => {
  const n = Number(sizeDraft.value)
  return Number.isSafeInteger(n) && n >= SIZE_RANGE[0] && n <= SIZE_RANGE[1] && !props.value.sizes.includes(n) && props.value.sizes.length < SIZES_MAX
})
function addSize() { if (canAddSize.value) { saveSizes([...props.value.sizes, Number(sizeDraft.value)]); sizeDraft.value = '' } }
const removeSize = (n) => saveSizes(props.value.sizes.filter((s) => s !== n))

// profiles
const editing = ref(null) // { index, form }
const form = computed(() => editing.value?.form)
const problems = computed(() => (form.value ? profileProblems(normal(form.value)) : []))
function normal(f) {
  const num = (v) => (v === '' || v === null ? NaN : Number(v))
  return withPaperSize({ ...f, name: String(f.name || '').trim(), edgeMm: num(f.edgeMm), spotName: String(f.spotName || '').trim(), rollWidthMm: num(f.rollWidthMm), maxLengthMm: num(f.maxLengthMm),
    marginMm: num(f.marginMm), paddingMm: num(f.paddingMm), bleedMm: num(f.bleedMm), borderMm: num(f.borderMm), frameBorderMm: num(f.frameBorderMm), frameRadiusMm: num(f.frameRadiusMm),
    borderHex: String(f.borderHex || '').toLowerCase(), frameHex: String(f.frameHex || '').toLowerCase(), frameCut: Boolean(f.frame && f.frameCut),
    cornerRadiusMm: f.corner === 'SQUARE' ? 0 : num(f.cornerRadiusMm), lineWidthPt: num(f.lineWidthPt),
    pricePerSqm: f.pricePerSqm === '' || f.pricePerSqm === null ? null : num(f.pricePerSqm) })
}
// the cutter software: its preset fills the cut colour, opaque faces and one file per page (each can still be changed)
function pickCutter(cutter) { editing.value = { ...editing.value, form: applyCutter(editing.value.form, cutter) } }
const openEdit = (index) => { editing.value = { index, form: { ...props.value.profiles[index], pricePerSqm: props.value.profiles[index].pricePerSqm ?? '' } } }
function openNew() {
  const base = props.value.profiles[0]
  editing.value = { index: -1, form: { ...base, id: newProfileId(props.value.profiles.map((p) => p.id)), name: '', pricePerSqm: '' } }
}
function submitProfile() {
  if (problems.value.length) return
  const row = normal(form.value)
  const profiles = props.value.profiles.map((p) => ({ ...p }))
  if (editing.value.index < 0) profiles.push(row); else profiles[editing.value.index] = row
  emit('save', { ...props.value, profiles }, () => { editing.value = null })
}
const setDefault = (id) => emit('save', { ...props.value, defaultProfileId: id })
function removeProfile(id) {
  const profiles = props.value.profiles.filter((p) => p.id !== id)
  emit('save', { ...props.value, profiles, defaultProfileId: props.value.defaultProfileId === id ? profiles[0].id : props.value.defaultProfileId })
}
// one 5 cm sticker drawn with the form's values (colour, border, frame, cut line), to see the change before saving
const preview = computed(() => {
  if (!form.value) return null
  const p = normal(form.value)
  if (profileProblems(p).length) return null
  const ring = borderRing(p), fr = frameRect(p, 5)
  return { view: `${fr.x - 1} ${fr.y - 1} ${fr.width + 2} ${fr.height + 2}`, colour: grownRect(p, 5, outsetOf(p)),
    ring: ring && { ...grownRect(p, 5, ring.offset), w: ring.width }, frame: p.frame ? fr : null, cut: cutRect(p, 5),
    frameCut: p.frameCut, dash: p.lineStyle === 'DASHED' ? '2 1' : null, p }
})
const fits = (p) => props.value.sizes.map((s) => `${s} ซม. ${perRow(p, s)} ดวง/แถว`).join(' · ')
const bad = (k) => problems.value.includes(k)
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="sticker-print-title" data-sticker-print>
    <div class="card-body gap-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="sticker-print-title" class="card-title">การพิมพ์สติกเกอร์ (ขนาดดวงและชุดค่าของร้าน)</h2>
          <p class="text-sm text-base-content/80">ตั้งตามที่ร้านพิมพ์กำหนด ผู้สั่งพิมพ์เลือก "พิมพ์ที่" ได้ที่หน้าพิมพ์ QR ทุกที่ได้สติกเกอร์แบบเดียวกัน การเปลี่ยนค่าถูกบันทึกใน audit</p>
        </div>
        <button v-if="canManage" class="btn btn-primary btn-sm" type="button" :disabled="busy || value.profiles.length >= PROFILES_MAX" data-print-profile-add @click="openNew">เพิ่มร้าน</button>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain' || phase === 'forbidden'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : errorText }}</span></div>
      <div v-else-if="phase === 'success'" class="alert alert-success" role="status" data-sticker-print-saved><span>บันทึกการตั้งค่าการพิมพ์สติกเกอร์แล้ว</span></div>

      <div class="rounded-box border border-base-300 p-3" data-sticker-logo-setting>
        <h3 class="font-semibold">โลโก้ตำรวจภูธรภาค 6 บนสติกเกอร์</h3>
        <p class="text-sm text-base-content/80">ตราอยู่มุมซ้ายบนข้างทะเบียน ขนาด QR และทะเบียนเท่าเดิม พื้นสีเข้มมีขอบขาวรอบตราให้เห็นชัด</p>
        <label class="mt-2 flex items-center gap-3">
          <input class="toggle toggle-primary" type="checkbox" :checked="(value.logo || 'HEADER') === 'HEADER'" :disabled="!canManage || busy"
            data-sticker-logo-toggle @change="emit('save', { ...value, logo: $event.target.checked ? 'HEADER' : 'NONE' })" />
          <span class="font-semibold">{{ (value.logo || 'HEADER') === 'HEADER' ? 'พิมพ์โลโก้' : 'ไม่พิมพ์โลโก้' }}</span>
        </label>
      </div>

      <div class="rounded-box border border-base-300 p-3">
        <h3 class="font-semibold">ขนาดดวงที่ให้เลือก ({{ SIZE_RANGE[0] }}–{{ SIZE_RANGE[1] }} ซม. ไม่เกิน {{ SIZES_MAX }} ขนาด)</h3>
        <div class="mt-2 flex flex-wrap items-center gap-2" data-sticker-sizes>
          <span v-for="n in value.sizes" :key="n" class="badge badge-lg gap-1 badge-outline" :data-size-chip="n">{{ n }} × {{ n }} ซม.
            <button v-if="canManage && value.sizes.length > 1 && !usedSizes.includes(n)" class="btn btn-ghost btn-xs" type="button" :disabled="busy" :aria-label="`เอาขนาด ${n} ซม. ออก`" @click="removeSize(n)">✕</button>
          </span>
          <template v-if="canManage && value.sizes.length < SIZES_MAX">
            <label class="sr-only" for="sticker-size-new">ขนาดใหม่ (ซม.)</label>
            <input id="sticker-size-new" v-model="sizeDraft" class="input input-bordered input-sm w-24" type="number" inputmode="numeric" :min="SIZE_RANGE[0]" :max="SIZE_RANGE[1]" placeholder="ซม." data-size-new />
            <button class="btn btn-sm" type="button" :disabled="!canAddSize || busy" data-size-add @click="addSize">เพิ่มขนาด</button>
          </template>
        </div>
        <p v-if="usedSizes.length" class="mt-2 text-xs text-base-content/70">ขนาดที่ประเภทบุคคลใช้อยู่ ({{ usedSizes.join(', ') }} ซม.) เอาออกไม่ได้</p>
      </div>

      <div class="grid gap-3 lg:grid-cols-2">
        <article v-for="(p, i) in value.profiles" :key="p.id" class="rounded-box border border-base-300 p-3" :data-print-profile="p.id">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <h3 class="font-semibold">{{ p.name }} <span v-if="p.id === value.defaultProfileId" class="badge badge-primary badge-sm">ค่าเริ่มต้น</span></h3>
            <div v-if="canManage" class="flex flex-wrap gap-1">
              <button class="btn btn-sm" type="button" :disabled="busy" :data-print-profile-edit="p.id" @click="openEdit(i)">แก้ไข</button>
              <button v-if="p.id !== value.defaultProfileId" class="btn btn-sm btn-ghost" type="button" :disabled="busy" @click="setDefault(p.id)">ตั้งเป็นค่าเริ่มต้น</button>
              <button v-if="value.profiles.length > 1" class="btn btn-sm btn-ghost" type="button" :disabled="busy" :aria-label="`ลบชุดค่า ${p.name}`" @click="removeProfile(p.id)">ลบ</button>
            </div>
          </div>
          <dl class="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt class="text-base-content/70">พิมพ์บน</dt><dd :data-profile-media="p.media">{{ mediaText(p) }} · ขอบไฟล์ {{ p.edgeMm }} มม.</dd>
            <dt class="text-base-content/70">เครื่องตัด</dt><dd :data-profile-cutter="p.cutter">{{ CUTTER_LABELS[p.cutter] || p.cutter }}{{ p.flatten ? ' · ภาพทึบ' : '' }}{{ p.pagePerFile ? ' · แยกไฟล์ละหน้า' : '' }}{{ p.separateCutFile ? ' · ไฟล์ตัดแยก' : '' }}</dd>
            <dt class="text-base-content/70">เส้นตัด</dt><dd>{{ p.cutLine === 'NONE' ? 'ไม่ใส่ในไฟล์ (ร้านตัดตามขอบดำ)' : `${p.cutLine === 'SPOT' ? `สีพิเศษ ${p.spotName}` : 'สีบานเย็น 100%'} · ${STYLE_TEXT[p.lineStyle]} ${p.lineWidthPt} pt` }}</dd>
            <dt class="text-base-content/70">ขอบ / กรอบ</dt><dd>{{ p.borderMm ? `ขอบดำ ${p.borderMm} มม. นอกลาย` : `ไม่มีขอบ · bleed ${p.bleedMm} มม.` }} · {{ p.frame ? `มีกรอบ${p.frameCut ? ' (ตัดตามกรอบด้วย)' : ''}` : 'ไม่มีกรอบ' }} {{ p.frame ? ` ขอบกรอบ ${p.frameBorderMm} มม. มุม ${p.frameRadiusMm} มม.` : '' }} · padding {{ p.paddingMm }} · margin {{ p.marginMm }} มม. · {{ p.corner === 'ROUND' ? `มุมมน ${p.cornerRadiusMm} มม.` : 'มุมเหลี่ยม' }}</dd>
            <dt class="text-base-content/70">อื่น ๆ</dt><dd>{{ p.registrationMarks ? 'ใส่มาร์กสี่มุม' : 'ไม่ใส่มาร์กสี่มุม' }} · {{ p.pricePerSqm === null ? 'ไม่ระบุราคา' : `${p.pricePerSqm.toLocaleString('th-TH')} บาท/ตร.ม.` }}</dd>
            <dt class="text-base-content/70">ต่อแถว</dt><dd>{{ fits(p) }}</dd>
          </dl>
        </article>
      </div>
    </div>

    <FormDialog :open="Boolean(editing)" :title="editing && editing.index < 0 ? 'เพิ่มร้าน / ชุดค่าการพิมพ์' : 'แก้ไขชุดค่าการพิมพ์'" @close="editing = null">
      <form v-if="form" class="grid gap-3" data-print-profile-form @submit.prevent="submitProfile">
        <label class="field-stack"><span class="label-text font-semibold">ชื่อร้าน / ชุดค่า</span><input v-model="form.name" class="input input-bordered w-full" :class="bad('name') ? 'input-error' : ''" maxlength="40" placeholder="เช่น ร้าน A ม้วน 120" data-profile-field="name" /></label>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="field-stack"><span class="label-text font-semibold">พิมพ์บน</span><select v-model="form.media" class="select select-bordered w-full" data-profile-field="media"><option v-for="m in MEDIA" :key="m" :value="m">{{ MEDIA_TEXT[m] }}</option></select></label>
          <label class="field-stack"><span class="label-text font-semibold">เครื่องตัด / โปรแกรมของร้าน</span><select :value="form.cutter" class="select select-bordered w-full" data-profile-field="cutter" @change="pickCutter($event.target.value)"><option v-for="c in CUTTERS" :key="c" :value="c">{{ CUTTER_LABELS[c] }}</option></select>
            <small class="text-base-content/70">เลือกแล้วระบบเติมชื่อสีเส้นตัดและรูปแบบไฟล์ให้ แก้ต่อได้ ทดลองพิมพ์ 1 แผ่นกับร้านก่อนใช้จริง</small></label>
          <template v-if="form.media === 'SHEET'">
            <label class="field-stack"><span class="label-text font-semibold">ขนาดกระดาษ</span><select v-model="form.paper" class="select select-bordered w-full" data-profile-field="paper"><option v-for="k in PAPER_NAMES" :key="k" :value="k">{{ paperOption(k) }}</option></select></label>
            <label v-if="form.paper !== 'CUSTOM'" class="field-stack"><span class="label-text font-semibold">แนวกระดาษ</span><select v-model="form.orientation" class="select select-bordered w-full" data-profile-field="orientation"><option v-for="o in ORIENTATIONS" :key="o" :value="o">{{ ORIENTATION_TEXT[o] }}</option></select></label>
          </template>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <label v-for="[k, label, unit] in fields" :key="k" class="field-stack"><span class="label-text font-semibold">{{ label }} ({{ range(k, unit) }})</span>
            <input v-model.number="form[k]" class="input input-bordered w-full" :class="bad(k) ? 'input-error' : ''" type="number" :step="rangeOf(k)[2]" :min="rangeOf(k)[0]" :max="rangeOf(k)[1]" :data-profile-field="k" /></label>
        </div>
        <fieldset class="grid gap-2 sm:grid-cols-2">
          <label class="field-stack"><span class="label-text font-semibold">ชนิดเส้นตัด</span><select v-model="form.cutLine" class="select select-bordered w-full" data-profile-field="cutLine"><option v-for="c in CUT_LINES" :key="c" :value="c">{{ CUT_TEXT[c] }}</option></select></label>
          <label v-if="form.cutLine === 'SPOT'" class="field-stack"><span class="label-text font-semibold">ชื่อสีพิเศษ (ตามโปรแกรมของร้าน)</span><input v-model="form.spotName" class="input input-bordered w-full font-mono" :class="bad('spotName') ? 'input-error' : ''" maxlength="32" placeholder="CutContour" data-profile-field="spotName" /></label>
          <label class="field-stack"><span class="label-text font-semibold">ลักษณะเส้น</span><select v-model="form.lineStyle" class="select select-bordered w-full" data-profile-field="lineStyle"><option v-for="c in LINE_STYLES" :key="c" :value="c">{{ STYLE_TEXT[c] }}</option></select></label>
          <label class="field-stack"><span class="label-text font-semibold">มุมสติกเกอร์</span><select v-model="form.corner" class="select select-bordered w-full" data-profile-field="corner"><option v-for="c in CORNERS" :key="c" :value="c">{{ CORNER_TEXT[c] }}</option></select></label>
          <label v-if="form.corner === 'ROUND'" class="field-stack"><span class="label-text font-semibold">รัศมีมุม ({{ range('cornerRadiusMm', 'มม.') }})</span><input v-model.number="form.cornerRadiusMm" class="input input-bordered w-full" :class="bad('cornerRadiusMm') ? 'input-error' : ''" type="number" step="0.5" min="0" max="10" data-profile-field="cornerRadiusMm" /></label>
          <label class="field-stack"><span class="label-text font-semibold">ตำแหน่งเส้นตัด (ถ้าใส่) บนขอบดำ</span><select v-model="form.cutPosition" class="select select-bordered w-full" :disabled="!(Number(form.borderMm) > 0) || form.cutLine === 'NONE'" data-profile-field="cutPosition"><option v-for="c in CUT_POSITIONS" :key="c" :value="c">{{ CUT_POS_TEXT[c] }}</option></select></label>
          <div class="field-stack"><span id="border-hex-label" class="label-text font-semibold">สีขอบ</span><div class="flex items-center gap-2"><input v-model="form.borderHex" type="color" class="h-11 w-14 cursor-pointer rounded border border-base-300" aria-labelledby="border-hex-label" data-profile-field="borderHex" /><code class="text-sm">{{ form.borderHex }}</code></div></div>
          <div class="field-stack"><span id="frame-hex-label" class="label-text font-semibold">สีเส้นกรอบ</span><div class="flex items-center gap-2"><input v-model="form.frameHex" type="color" class="h-11 w-14 cursor-pointer rounded border border-base-300" aria-labelledby="frame-hex-label" data-profile-field="frameHex" /><code class="text-sm">{{ form.frameHex }}</code></div></div>
          <label class="field-stack"><span class="label-text font-semibold">ราคาต่อ ตร.ม. (บาท, เว้นว่างได้)</span><input v-model="form.pricePerSqm" class="input input-bordered w-full" :class="bad('pricePerSqm') ? 'input-error' : ''" type="number" step="0.01" min="0" data-profile-field="pricePerSqm" /></label>
        </fieldset>
        <label class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.frame" type="checkbox" class="checkbox mt-0.5" data-profile-field="frame" /><span>มีกรอบรอบแต่ละดวง <small class="block text-base-content/70">กล่องรอบดวง มีขอบ สี มุมโค้ง padding และ margin ของตัวเอง</small></span></label>
        <label v-if="form.frame" class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.frameCut" type="checkbox" class="checkbox mt-0.5" data-profile-field="frameCut" /><span>ให้เครื่องตัดตามกรอบด้วย <small class="block text-base-content/70">กรอบจะเป็นเส้นตัดเส้นที่สอง (ตัดแยกชิ้น) ถามร้านก่อนเปิด</small></span></label>
        <figure v-if="preview" class="flex items-center gap-4 rounded-box bg-base-200 p-3" data-profile-preview>
          <svg :viewBox="preview.view" class="h-28 w-28 shrink-0 bg-white" role="img" aria-label="ตัวอย่างสติกเกอร์ 1 ดวงตามค่าที่กรอก">
            <rect v-bind="preview.colour" fill="#1f3f99" />
            <rect x="15" y="15" width="20" height="20" fill="#ffffff" />
            <rect v-if="preview.ring" v-bind="preview.ring" fill="none" :stroke="preview.p.borderHex" :stroke-width="preview.ring.w" />
            <rect v-if="preview.frame" v-bind="preview.frame" fill="none" :stroke="preview.frameCut ? '#ff00ff' : preview.p.frameHex" :stroke-width="preview.frameCut ? 0.3 : Math.max(preview.p.frameBorderMm, 0.1)" :stroke-dasharray="preview.frameCut ? preview.dash : null" />
            <rect v-if="preview.cut" v-bind="preview.cut" fill="none" stroke="#ff00ff" stroke-width="0.3" :stroke-dasharray="preview.dash" />
          </svg>
          <figcaption class="text-sm">ตัวอย่างดวง 5 ซม. · {{ preview.p.borderMm ? `ขอบดำ ${preview.p.borderMm} มม. อยู่นอกลาย ร้านตัดตามขอบนี้` : 'ไม่มีขอบ' }} · {{ preview.cut ? 'เส้นบานเย็น = เส้นตัดในไฟล์ (ไม่พิมพ์)' : 'ไม่มีเส้นตัดในไฟล์' }} · เส้นกรอบ{{ preview.frameCut ? 'ถูกตัดด้วย' : 'พิมพ์เป็นเส้นบาง' }}</figcaption>
        </figure>
        <label class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.flatten" type="checkbox" class="checkbox mt-0.5" data-profile-field="flatten" /><span>ภาพสติกเกอร์เป็นภาพทึบ (แนะนำ) <small class="block text-base-content/70">ไฟล์ไม่มีความโปร่งใส โปรแกรมของร้านบางรุ่นไม่ยอมตัดไฟล์ที่มีความโปร่งใส ไฟล์ใหญ่ขึ้นเล็กน้อย</small></span></label>
        <label class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.pagePerFile" type="checkbox" class="checkbox mt-0.5" data-profile-field="pagePerFile" /><span>แยกไฟล์ละหน้า <small class="block text-base-content/70">บางโปรแกรม (เช่น Mimaki RasterLink) พิมพ์และตัดได้ครั้งละ 1 หน้า</small></span></label>
        <label class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.separateCutFile" type="checkbox" class="checkbox mt-0.5" data-profile-field="separateCutFile" /><span>แยกไฟล์ตัดออกจากไฟล์พิมพ์ <small class="block text-base-content/70">สำหรับร้านที่พิมพ์ด้วยเครื่องพิมพ์ดิจิทัลแล้วตัดด้วยเครื่องตัดอีกเครื่อง ไฟล์พิมพ์จะไม่มีเส้นตัด (เครื่องพิมพ์จะได้ไม่พิมพ์เส้นสีบานเย็นออกมา)</small></span></label>
        <label class="flex min-h-11 cursor-pointer items-start gap-3 whitespace-normal"><input v-model="form.registrationMarks" type="checkbox" class="checkbox mt-0.5" data-profile-field="registrationMarks" /><span>ใส่มาร์กสี่มุมให้เครื่องตัด <small class="block text-base-content/70">ส่วนใหญ่โปรแกรมของร้านใส่ให้เอง ถามร้านก่อนเปิด</small></span></label>
        <p v-if="problems.length" class="text-sm font-medium text-error" role="alert">มีช่องที่ค่าอยู่นอกช่วง กรุณาแก้ช่องที่มีกรอบแดง</p>
        <div class="flex justify-end gap-2">
          <button class="btn" type="button" @click="editing = null">ยกเลิก</button>
          <button class="btn btn-primary" type="submit" :disabled="problems.length > 0 || busy" data-print-profile-save><span v-if="busy" class="loading loading-spinner loading-sm"></span>บันทึก</button>
        </div>
      </form>
    </FormDialog>
  </section>
</template>
