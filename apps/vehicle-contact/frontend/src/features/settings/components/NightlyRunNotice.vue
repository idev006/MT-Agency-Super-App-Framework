<script setup>
// VC-ADR-089 M2: when the nightly job (backup + cleanups) last ran — a plain warning when it has stopped
import { computed } from 'vue'
import { nightlyRunNotice } from '../../../domain/settings/nightly-run.js'

const props = defineProps({ run: { type: Object, default: null }, problemsOnly: { type: Boolean, default: false } })
const notice = computed(() => nightlyRunNotice(props.run))
const CLASS = { error: 'alert-error', warning: 'alert-warning', ok: 'alert-success alert-soft' }
</script>

<template>
  <div v-if="notice && !(problemsOnly && notice.level === 'ok')" class="alert mb-4" :class="CLASS[notice.level]"
    :role="notice.level === 'ok' ? 'status' : 'alert'" data-nightly-run :data-level="notice.level">
    <div><strong>{{ notice.title }}</strong><p class="text-sm">{{ notice.detail }}</p></div>
  </div>
</template>
