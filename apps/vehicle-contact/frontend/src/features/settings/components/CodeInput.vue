<script setup>
import { computed, nextTick, ref } from 'vue'
import { CODE_LENGTH, onlyDigits } from '../../../domain/settings/system-mode.js'

// VC-ADR-068 B5 (U5): the 6-digit e-mail code as 6 boxes. Typing moves on, Backspace moves back, pasting the whole
// code (or "123 456") fills every box. v-model holds the digits only.
const props = defineProps({ modelValue: { type: String, default: '' }, label: { type: String, required: true }, disabled: Boolean })
const emit = defineEmits(['update:modelValue', 'complete'])
const boxes = ref([])
const digits = computed(() => Array.from({ length: CODE_LENGTH }, (_, i) => props.modelValue[i] || ''))
function set(value) {
  const v = onlyDigits(value)
  emit('update:modelValue', v)
  if (v.length === CODE_LENGTH) emit('complete', v)
  return v
}
async function focusAt(i) { await nextTick(); boxes.value[Math.max(0, Math.min(CODE_LENGTH - 1, i))]?.focus() }
function onInput(i, event) {
  const typed = onlyDigits(event.target.value)
  if (typed.length > 1) { const v = set(props.modelValue.slice(0, i) + typed); focusAt(v.length); return }
  const next = digits.value.slice(); next[i] = typed
  const v = set(next.join(''))
  event.target.value = digits.value[i] || typed
  if (typed) focusAt(Math.min(i + 1, v.length))
}
function onKey(i, event) {
  if (event.key === 'Backspace' && !digits.value[i] && i > 0) { event.preventDefault(); set(props.modelValue.slice(0, i - 1)); focusAt(i - 1) }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); focusAt(i - 1) }
  else if (event.key === 'ArrowRight') { event.preventDefault(); focusAt(i + 1) }
}
function onPaste(event) {
  const text = event.clipboardData?.getData('text') || ''
  if (!onlyDigits(text)) return
  event.preventDefault()
  focusAt(set(text).length)
}
defineExpose({ focus: () => focusAt(props.modelValue.length) })
</script>

<template>
  <fieldset class="flex flex-col gap-2" :disabled="disabled" data-code-input>
    <legend class="label-text mb-2 font-semibold">{{ label }}</legend>
    <div class="flex gap-2" @paste="onPaste">
      <input v-for="(d, i) in digits" :key="i" :ref="(el) => { boxes[i] = el }" :value="d" class="input input-bordered size-12 p-0 text-center font-mono text-xl"
        inputmode="numeric" autocomplete="one-time-code" maxlength="6" :aria-label="`${label} หลักที่ ${i + 1} จาก 6`" @input="onInput(i, $event)" @keydown="onKey(i, $event)" @focus="$event.target.select()" />
    </div>
  </fieldset>
</template>
