<script setup>
import { computed } from 'vue'
import { ICON_PATHS, ICON_NAMES } from './icon-paths.js'

const props = defineProps({
  name: { type: String, required: true, validator: (value) => ICON_NAMES.includes(value) },
  label: { type: String, default: '' },
  sizeClass: { type: String, default: 'size-5' },
})
const paths = computed(() => ICON_PATHS[props.name] || [])
</script>

<template>
  <svg :class="sizeClass" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" :aria-hidden="label ? undefined : 'true'" :role="label ? 'img' : undefined" :aria-label="label || undefined">
    <path v-for="path in paths" :key="path" :d="path" />
  </svg>
</template>
