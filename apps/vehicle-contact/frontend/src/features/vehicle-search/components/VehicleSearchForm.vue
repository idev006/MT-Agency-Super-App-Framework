<script setup>
// VC-ADR-087 PR 2: one box — type what you remember ("กท", "1234", "กท 1234", "กท 1234 กรุงเทพ", "1234 โคราช");
// the line under the box says what the system understood; Enter / the button searches at once. The province box is
// optional (a filter); the last province used is offered as a one-tap suggestion, never applied by itself.
import { computed, ref } from 'vue'
import SearchableReferenceCombobox from '../../reference-data/components/SearchableReferenceCombobox.vue'
import { PROVINCES, provinceLabel } from '../../../domain/reference/provinces.js'
import { QUERY_ERROR_TEXT, understandQuery } from '../../../domain/vehicles/search-query.js'

defineProps({ busy: { type: Boolean, default: false } })
const emit = defineEmits(['search'])
const LAST_PROVINCE = 'p6vc.search.lastProvince'
const text = ref('')
const province = ref('')
const submitted = ref(false)
const recent = ref(readRecent())
const understood = computed(() => understandQuery(text.value, province.value))
const error = computed(() => (submitted.value && !understood.value.valid ? QUERY_ERROR_TEXT[understood.value.reason] || '' : ''))
const suggestRecent = computed(() => recent.value && !province.value && PROVINCES.some((p) => p.code === recent.value))

function readRecent() { try { return globalThis.localStorage?.getItem(LAST_PROVINCE) || '' } catch { return '' } }
function remember(code) { try { if (code) globalThis.localStorage?.setItem(LAST_PROVINCE, code) } catch { /* private mode */ } }

function submit() {
  submitted.value = true
  if (!understood.value.valid) return
  remember(understood.value.criteria.province || province.value)
  submitted.value = false
  emit('search', understood.value.criteria)
}
// "กท 1234 สุ…" matched several provinces: keep the plate part, take the chosen province, search
function chooseProvince(code) { text.value = understood.value.plateText; province.value = code; submit() }
</script>

<template>
  <form class="card card-border bg-base-100 shadow-none" novalidate data-smart-search @submit.prevent="submit">
    <fieldset class="card-body fieldset gap-5 p-5 sm:p-6" :disabled="busy">
      <legend class="fieldset-legend text-lg font-medium">ค้นหาจากทะเบียนรถ</legend>
      <div class="p6-form-row md:grid-cols-[minmax(0,1.4fr)_minmax(12rem,.6fr)_auto]">
        <label class="field-stack">
          <span class="label font-medium text-base-content">ทะเบียน (พิมพ์เท่าที่จำได้)</span>
          <input v-model="text" class="input input-bordered w-full text-lg" name="query" type="search" enterkeyhint="search" autocomplete="off" maxlength="80"
            placeholder="เช่น กท 1234 หรือ 1234 โคราช" :aria-invalid="Boolean(error)" aria-describedby="query-understood">
          <span id="query-understood" class="text-sm text-base-content/80" data-understood>{{ understood.summary ? `ระบบเข้าใจว่า: ${understood.summary}` : 'พิมพ์หมวดอักษร เลขทะเบียน หรือทั้งคู่ จะพิมพ์จังหวัดต่อท้ายก็ได้' }}</span>
          <span v-if="error" class="text-sm font-medium text-error" role="alert">{{ error }}</span>
        </label>
        <div class="field-stack">
          <span class="label font-medium text-base-content">จังหวัด (ไม่บังคับ)</span>
          <SearchableReferenceCombobox v-model="province" label="จังหวัด (ไม่บังคับ)" placeholder="ทุกจังหวัด" :options="PROVINCES" />
          <button v-if="suggestRecent" class="btn btn-ghost btn-xs justify-start" type="button" @click="province = recent">ใช้จังหวัดล่าสุด: {{ provinceLabel(recent) }}</button>
          <button v-else-if="province" class="btn btn-ghost btn-xs justify-start" type="button" @click="province = ''">ล้างจังหวัด (ค้นทุกจังหวัด)</button>
        </div>
        <div class="p6-row-action"><button class="btn btn-primary w-full px-8" type="submit" :disabled="busy">
          <span v-if="busy" class="loading loading-spinner loading-sm" aria-hidden="true"></span>
          {{ busy ? 'กำลังค้นหา…' : 'ค้นหา' }}
        </button></div>
      </div>
      <div v-if="submitted && understood.choices.length" class="flex flex-wrap gap-2" role="group" aria-label="เลือกจังหวัด" data-province-choices>
        <button v-for="choice in understood.choices" :key="choice.code" class="btn btn-sm" type="button" @click="chooseProvince(choice.code)">{{ choice.label }}</button>
      </div>
      <p v-if="busy" class="text-sm text-base-content/80" role="status">ระบบส่วนกลางอาจใช้เวลาหลายวินาที กรุณารอ</p>
    </fieldset>
  </form>
</template>
