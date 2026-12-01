<script setup>
import { computed, ref } from 'vue'
import FormDialog from '../../../components/common/FormDialog.vue'
import { CORNERS, CUT_LINES, LINE_STYLES, PROFILES_MAX, PROFILE_RANGES, SIZE_RANGE, SIZES_MAX, newProfileId, profileProblems, validSizes } from '../../../domain/qr/sticker-print.js'
import { perRow } from '../../../domain/qr/roll-layout.js'

// VC-ADR-070 (owner 2026-12-01 "เรื่องเหล่านี้ คุณและทีมงานควรออกแบบ ให้ systemadmin ตั้งค่าได้"): the sticker sizes offered and
// one profile per print shop (roll width, cut line, gap, corners, bleed, marks, length per file, price). The print page
// lets the printer pick a profile. The server checks every value again and audits the change.
const props = defineProps({
  value: { type: Object, required: true }, // { sizes, profiles, defaultProfileId }
  usedSizes: { type: Array, default: () => [] }, // sizes the active person types use (cannot be removed)
  canManage: Boolean,
  phase: { type: String, default: 'idle' },
  failureCode: { type: String, default: '' },
})
const emit = defineEmits(['save'])
const busy = computed(() => props.phase === 'submitting')
const CUT_TEXT = Object.freeze({ MAGENTA: 'เส้นสีบานเย็น 100% (ธรรมดา)', SPOT: 'สีพิเศษ (spot colour) ตั้งชื่อได้' })
const STYLE_TEXT = Object.freeze({ SOLID: 'เส้นทึบ', DASHED: 'เส้นประ' })
const CORNER_TEXT = Object.freeze({ SQUARE: 'มุมเหลี่ยม', ROUND: 'มุมมน' })
const range = (k, unit) => `${PROFILE_RANGES[k][0]}–${PROFILE_RANGES[k][1].toLocaleString('th-TH')} ${unit}`
const FIELDS = Object.freeze([
  ['rollWidthMm', 'หน้ากว้างม้วน / แผ่น', 'มม.'], ['maxLengthMm', 'ความยาวสูงสุดต่อไฟล์', 'มม.'], ['gapMm', 'ระยะห่างระหว่างเส้นตัด', 'มม.'],
  ['bleedMm', 'สีเลยเส้นตัด (bleed)', 'มม.'], ['lineWidthPt', 'ความหนาเส้นตัด', 'pt'],
])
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
  return { ...f, name: String(f.name || '').trim(), spotName: String(f.spotName || '').trim(), rollWidthMm: num(f.rollWidthMm), maxLengthMm: num(f.maxLengthMm),
    gapMm: num(f.gapMm), bleedMm: num(f.bleedMm), cornerRadiusMm: f.corner === 'SQUARE' ? 0 : num(f.cornerRadiusMm), lineWidthPt: num(f.lineWidthPt),
    pricePerSqm: f.pricePerSqm === '' || f.pricePerSqm === null ? null : num(f.pricePerSqm) }
}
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
const fits = (p) => props.value.sizes.map((s) => `${s} ซม. ${perRow(p, s)} ดวง/แถว`).join(' · ')
const bad = (k) => problems.value.includes(k)
</script>

<template>
  <section class="card card-border bg-base-100 shadow-none" aria-labelledby="sticker-print-title" data-sticker-print>
    <div class="card-body gap-4">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="sticker-print-title" class="card-title">การพิมพ์สติกเกอร์ (ขนาดดวงและชุดค่าของร้าน)</h2>
          <p class="text-sm text-base-content/80">ตั้งตามที่ร้านพิมพ์กำหนด ผู้สั่งพิมพ์เลือกร้านได้ที่หน้าพิมพ์ QR แบบ "ส่งร้าน: ม้วน / ไดคัท" การเปลี่ยนค่าถูกบันทึกใน audit</p>
        </div>
        <button v-if="canManage" class="btn btn-primary btn-sm" type="button" :disabled="busy || value.profiles.length >= PROFILES_MAX" data-print-profile-add @click="openNew">เพิ่มร้าน</button>
      </div>
      <div v-if="phase === 'error' || phase === 'uncertain' || phase === 'forbidden'" class="alert alert-error" role="alert"><span>{{ phase === 'uncertain' ? 'ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดหน้าใหม่' : errorText }}</span></div>
      <div v-else-if="phase === 'success'" class="alert alert-success" role="status" data-sticker-print-saved><span>บันทึกการตั้งค่าการพิมพ์สติกเกอร์แล้ว</span></div>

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
            <dt class="text-base-content/70">ม้วน / ไฟล์</dt><dd>กว้าง {{ p.rollWidthMm / 10 }} ซม. · ยาวไม่เกิน {{ p.maxLengthMm / 10 }} ซม. ต่อไฟล์</dd>
            <dt class="text-base-content/70">เส้นตัด</dt><dd>{{ p.cutLine === 'SPOT' ? `สีพิเศษ ${p.spotName}` : 'สีบานเย็น 100%' }} · {{ STYLE_TEXT[p.lineStyle] }} {{ p.lineWidthPt }} pt</dd>
            <dt class="text-base-content/70">ระยะ / มุม</dt><dd>ห่าง {{ p.gapMm }} มม. · bleed {{ p.bleedMm }} มม. · {{ p.corner === 'ROUND' ? `มุมมน ${p.cornerRadiusMm} มม.` : 'มุมเหลี่ยม' }}</dd>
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
          <label v-for="[k, label, unit] in FIELDS" :key="k" class="field-stack"><span class="label-text font-semibold">{{ label }} ({{ range(k, unit) }})</span>
            <input v-model.number="form[k]" class="input input-bordered w-full" :class="bad(k) ? 'input-error' : ''" type="number" :step="PROFILE_RANGES[k][2]" :min="PROFILE_RANGES[k][0]" :max="PROFILE_RANGES[k][1]" :data-profile-field="k" /></label>
        </div>
        <fieldset class="grid gap-2 sm:grid-cols-2">
          <label class="field-stack"><span class="label-text font-semibold">ชนิดเส้นตัด</span><select v-model="form.cutLine" class="select select-bordered w-full" data-profile-field="cutLine"><option v-for="c in CUT_LINES" :key="c" :value="c">{{ CUT_TEXT[c] }}</option></select></label>
          <label v-if="form.cutLine === 'SPOT'" class="field-stack"><span class="label-text font-semibold">ชื่อสีพิเศษ (ตามโปรแกรมของร้าน)</span><input v-model="form.spotName" class="input input-bordered w-full font-mono" :class="bad('spotName') ? 'input-error' : ''" maxlength="32" placeholder="CutContour" data-profile-field="spotName" /></label>
          <label class="field-stack"><span class="label-text font-semibold">ลักษณะเส้น</span><select v-model="form.lineStyle" class="select select-bordered w-full" data-profile-field="lineStyle"><option v-for="c in LINE_STYLES" :key="c" :value="c">{{ STYLE_TEXT[c] }}</option></select></label>
          <label class="field-stack"><span class="label-text font-semibold">มุมสติกเกอร์</span><select v-model="form.corner" class="select select-bordered w-full" data-profile-field="corner"><option v-for="c in CORNERS" :key="c" :value="c">{{ CORNER_TEXT[c] }}</option></select></label>
          <label v-if="form.corner === 'ROUND'" class="field-stack"><span class="label-text font-semibold">รัศมีมุม ({{ range('cornerRadiusMm', 'มม.') }})</span><input v-model.number="form.cornerRadiusMm" class="input input-bordered w-full" :class="bad('cornerRadiusMm') ? 'input-error' : ''" type="number" step="0.5" min="0" max="10" data-profile-field="cornerRadiusMm" /></label>
          <label class="field-stack"><span class="label-text font-semibold">ราคาต่อ ตร.ม. (บาท, เว้นว่างได้)</span><input v-model="form.pricePerSqm" class="input input-bordered w-full" :class="bad('pricePerSqm') ? 'input-error' : ''" type="number" step="0.01" min="0" data-profile-field="pricePerSqm" /></label>
        </fieldset>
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
