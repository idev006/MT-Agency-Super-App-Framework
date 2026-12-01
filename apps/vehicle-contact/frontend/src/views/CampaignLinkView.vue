<script setup>
import { onMounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'
import RegistrationIntakePage from '../pages/RegistrationIntakePage.vue'
import { useSessionStore } from '../stores/session.js'

// VC-ADR-071: the campaign link (#/register?c=<code>, from the QR the staff hand out). A signed-in user who may receive
// registrations goes to the staff intake page (as before, VC-ADR-031); anyone else gets the public form — no sign-in, the
// code comes from the link (nothing to type). Whether the campaign accepts the public is decided by the server.
const route = useRoute()
const router = useRouter()
const auth = useSessionStore()
const { authenticated, permissions } = storeToRefs(auth)
const staff = computed(() => Boolean(authenticated.value) && (permissions.value || []).includes('vehicle.registration.approve'))
onMounted(() => {
  if (staff.value) router.replace({ name: 'registration-intake', query: typeof route.query.c === 'string' ? { c: route.query.c } : {} })
})
</script>

<template>
  <main v-if="!staff" class="min-h-dvh bg-base-200 px-3 py-6 sm:px-6" data-public-registration>
    <div class="mx-auto max-w-5xl"><RegistrationIntakePage audience="public" /></div>
  </main>
</template>
