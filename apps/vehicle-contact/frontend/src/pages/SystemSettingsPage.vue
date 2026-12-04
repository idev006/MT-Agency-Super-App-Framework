<script setup>
import { computed, inject, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { systemSettingsRepositoryKey } from '../application/settings/system-settings-port.js'
import { systemLifecycleRepositoryKey } from '../application/settings/system-lifecycle-port.js'
import OperationalContextStrip from '../components/page/OperationalContextStrip.vue'
import PageTemplateComponent from '../components/page/PageTemplateComponent.vue'
import SystemSettingsForm from '../features/settings/components/SystemSettingsForm.vue'
import StickerCategorySettings from '../features/settings/components/StickerCategorySettings.vue'
import SystemResetPanel from '../features/settings/components/SystemResetPanel.vue'
import SystemLifecycleCards from '../features/settings/components/SystemLifecycleCards.vue'
import LogPolicySettings from '../features/settings/components/LogPolicySettings.vue'
import PhotoPolicySettings from '../features/settings/components/PhotoPolicySettings.vue'
import RejectedRetentionSettings from '../features/settings/components/RejectedRetentionSettings.vue'
import DataLifecycleSettings from '../features/settings/components/DataLifecycleSettings.vue'
import SystemLifecyclePanel from '../features/settings/components/SystemLifecyclePanel.vue'
import BackupReviewPanel from '../features/settings/components/BackupReviewPanel.vue'
import LifecycleLimitsSettings from '../features/settings/components/LifecycleLimitsSettings.vue'
import StickerPrintSettings from '../features/settings/components/StickerPrintSettings.vue'
import PublicRegistrationSettings from '../features/settings/components/PublicRegistrationSettings.vue'
import MaintenanceSettings from '../features/settings/components/MaintenanceSettings.vue'
import NightlyRunNotice from '../features/settings/components/NightlyRunNotice.vue'
import { useSystemSettings } from '../features/settings/useSystemSettings.js'
import { useSessionStore } from '../stores/session.js'

const auth = useSessionStore()
const { roles, permissions, session, transport } = storeToRefs(auth)
const settingsRepository = inject(systemSettingsRepositoryKey)
const lifecycleRepository = inject(systemLifecycleRepositoryKey, null)
// VC-ADR-068 B5 (U11): four tabs; every card that deletes data is on the last one only
const TABS = Object.freeze([{ id: 'general', label: 'ทั่วไป' }, { id: 'logs', label: 'การบันทึกประวัติ' }, { id: 'media', label: 'รูปและสติกเกอร์' }, { id: 'data', label: 'ข้อมูลระบบ' }])
const tab = ref('general')
function tabKey(event, i) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
  if (!step) return
  const next = TABS[(i + step + TABS.length) % TABS.length]
  tab.value = next.id
  document.getElementById(`settings-tab-${next.id}`)?.focus()
}
const systemSettings = useSystemSettings({ repository: settingsRepository, permissions })
// VC-ADR-039: shown only to sessions with system.reset (the server also checks it and its own switch)
const canReset = computed(() => (permissions.value || []).includes('system.reset') && typeof settingsRepository?.resetPreview === 'function')
// VC-ADR-063: the two data use cases apart — init (UC-ADMIN-05, state only) and the test-data reset (UC-ADMIN-04)
const lifecycle = computed(() => systemSettings.settings.value?.systemLifecycle || null)
onMounted(() => systemSettings.load())
async function saveStickers(list, done) { if (await systemSettings.saveStickerCategories(list)) done() }
async function saveLogPolicy(list, done) { if (await systemSettings.saveLogPolicy(list)) done() }
async function savePhotoPolicy(policy) { await systemSettings.savePhotoPolicy(policy) }
async function saveRejectedDays(days) { await systemSettings.saveRejectedDays(days) }
async function saveDataLifecycle(value) { await systemSettings.saveDataLifecycle(value) }
// VC-ADR-068: the press-limits card only for the data owner (known once the lifecycle panel's owner check answers)
const isDataOwner = ref(false)
// VC-ADR-079 (owner 2026-12-03): backup + restore are any SYSTEM_ADMIN (the role in the session; the server checks it too)
const isSystemAdmin = computed(() => (roles.value || []).includes('SYSTEM_ADMIN'))
const backupPanel = ref(null) // VC-ADR-082: the set list is read again when a run ends
const lifecyclePanel = ref(null) // VC-ADR-078 PR 5: follows a whole-system restore started from the backup card
async function saveLifecycleLimits(limits) { await systemSettings.saveLifecycleLimits(limits) }
// VC-ADR-070: sticker sizes + print-shop profiles; the sizes active person types use cannot be removed
async function saveStickerPrint(value, done) { if (await systemSettings.saveStickerPrint(value) && done) done() }
const usedSizes = computed(() => [...new Set((systemSettings.settings.value?.stickerCategories || []).filter((c) => c.active).map((c) => c.size))].sort((a, b) => a - b))
</script>

<template>
  <PageTemplateComponent eyebrow="การดูแลระบบ" title="ตั้งค่าระบบ" description="กำหนดอายุ session นโยบายการเก็บข้อมูล ประเภทบุคคล/สีสติกเกอร์ การบันทึกประวัติ และกฎของรูปถ่าย">
    <template #breadcrumbs><RouterLink class="link" :to="{ name: 'dashboard' }">ภาพรวม</RouterLink><span aria-hidden="true"> / </span><span aria-current="page">ตั้งค่าระบบ</span></template>
    <template #actions><span v-if="!systemSettings.canManage.value" class="badge badge-ghost">อ่านอย่างเดียว</span></template>
    <template #context><OperationalContextStrip :roles="roles" :transport="transport" :expires-at="session?.expiresAt" /></template>
    <div v-if="systemSettings.phase.value === 'idle' || systemSettings.phase.value === 'loading'" class="space-y-3" role="status"><span class="sr-only">กำลังโหลดการตั้งค่าระบบ</span><div class="skeleton h-52 w-full"></div></div>
    <div v-else-if="systemSettings.phase.value === 'forbidden'" class="alert alert-warning"><span>เซสชันนี้ไม่มีสิทธิ์อ่านการตั้งค่าระบบ</span></div>
    <div v-else-if="systemSettings.phase.value === 'unauthenticated'" class="alert alert-warning"><span>เซสชันสิ้นสุดแล้ว กรุณาเข้าสู่ระบบใหม่</span></div>
    <div v-else-if="systemSettings.phase.value === 'error'" class="alert alert-error"><div><strong>โหลดการตั้งค่าไม่สำเร็จ</strong><button class="btn btn-sm mt-2" type="button" @click="systemSettings.load">ลองอีกครั้ง</button></div></div>
    <template v-else>
      <div v-if="systemSettings.savePhase.value === 'uncertain'" class="alert alert-warning mb-4"><span>ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดค่าใหม่ก่อนบันทึกซ้ำ</span></div>
      <div v-else-if="systemSettings.savePhase.value === 'error'" class="alert alert-error mb-4"><span>บันทึกการตั้งค่าไม่สำเร็จ</span></div>
      <div v-else-if="systemSettings.savePhase.value === 'success'" class="alert alert-success mb-4"><span>บันทึกการตั้งค่าระบบแล้ว</span></div>
      <NightlyRunNotice :run="systemSettings.settings.value?.nightlyRun || null" />
      <div role="tablist" class="tabs tabs-border mb-6 overflow-x-auto" aria-label="หมวดการตั้งค่า" data-settings-tabs>
        <button v-for="(t, i) in TABS" :id="`settings-tab-${t.id}`" :key="t.id" class="tab min-h-11 whitespace-nowrap" :class="{ 'tab-active': tab === t.id }" type="button" role="tab"
          :aria-selected="tab === t.id" :aria-controls="`settings-panel-${t.id}`" :tabindex="tab === t.id ? 0 : -1" @click="tab = t.id" @keydown="tabKey($event, i)">{{ t.label }}</button>
      </div>
      <div v-show="tab === 'general'" id="settings-panel-general" role="tabpanel" aria-labelledby="settings-tab-general">
      <SystemSettingsForm :settings="systemSettings.settings.value" :can-manage="systemSettings.canManage.value" :busy="systemSettings.savePhase.value === 'submitting'" @save="systemSettings.save" />
      <PublicRegistrationSettings v-if="systemSettings.settings.value?.publicRegistration" class="mt-6" :value="systemSettings.settings.value.publicRegistration"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.publicPhase.value" :failure-code="systemSettings.publicFailure.value?.code || ''" @save="systemSettings.savePublicRegistration" />
      <MaintenanceSettings v-if="isSystemAdmin" class="mt-6" />
      </div>
      <div v-show="tab === 'media'" id="settings-panel-media" role="tabpanel" aria-labelledby="settings-tab-media">
      <StickerCategorySettings class="mt-6" :categories="systemSettings.settings.value?.stickerCategories || []" :can-manage="systemSettings.canManage.value"
        :phase="systemSettings.stickerPhase.value" :failure-code="systemSettings.stickerFailure.value?.code || ''" :sizes="systemSettings.settings.value?.stickerPrint?.sizes" @save="saveStickers" />
      <StickerPrintSettings v-if="systemSettings.settings.value?.stickerPrint" class="mt-6" :value="systemSettings.settings.value.stickerPrint" :used-sizes="usedSizes"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.printPhase.value" :failure-code="systemSettings.printFailure.value?.code || ''" @save="saveStickerPrint" />
      <PhotoPolicySettings v-if="systemSettings.settings.value?.photoPolicy" class="mt-6" :policy="systemSettings.settings.value.photoPolicy"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.photoPhase.value" :failure-code="systemSettings.photoFailure.value?.code || ''" @save="savePhotoPolicy" />
      </div>
      <div v-show="tab === 'logs'" id="settings-panel-logs" role="tabpanel" aria-labelledby="settings-tab-logs">
      <LogPolicySettings v-if="systemSettings.settings.value?.logPolicy" :policy="systemSettings.settings.value.logPolicy" :counts="systemSettings.settings.value.logCounts"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.logPhase.value" :failure-code="systemSettings.logFailure.value?.code || ''" @save="saveLogPolicy" />
      <RejectedRetentionSettings v-if="systemSettings.settings.value?.rejectedRequestDays" class="mt-6" :days="systemSettings.settings.value.rejectedRequestDays"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.rejectedPhase.value" :failure-code="systemSettings.rejectedFailure.value?.code || ''" @save="saveRejectedDays" />
      <DataLifecycleSettings v-if="systemSettings.settings.value?.dataLifecycle" class="mt-6" :value="systemSettings.settings.value.dataLifecycle" :rejected-days="systemSettings.settings.value.rejectedRequestDays || 90"
        :can-manage="systemSettings.canManage.value" :phase="systemSettings.lifecyclePhase.value" :failure-code="systemSettings.lifecycleFailure.value?.code || ''" @save="saveDataLifecycle" />
      </div>
      <div v-show="tab === 'data'" id="settings-panel-data" role="tabpanel" aria-labelledby="settings-tab-data">
      <SystemLifecyclePanel v-if="lifecycleRepository && systemSettings.canManage.value" ref="lifecyclePanel" class="mb-6" :repository="lifecycleRepository" :system-admin="isSystemAdmin" @access="isDataOwner = $event === 'owner'" @finished="backupPanel?.load()" />
      <LifecycleLimitsSettings v-if="isDataOwner && systemSettings.settings.value?.lifecycleLimits" class="mb-6" :limits="systemSettings.settings.value.lifecycleLimits"
        :phase="systemSettings.limitsPhase.value" :failure-code="systemSettings.limitsFailure.value?.code || ''" @save="saveLifecycleLimits" />
      <BackupReviewPanel ref="backupPanel" v-if="isSystemAdmin && lifecycleRepository?.backupList" class="mb-6" :repository="lifecycleRepository" @restore-started="lifecyclePanel?.started($event)" />
      <SystemLifecycleCards v-if="lifecycle" :lifecycle="lifecycle" :show-reset-card="canReset" />
      <SystemResetPanel v-if="canReset && (!lifecycle || lifecycle.testDataReset.available)" class="mt-6" :repository="settingsRepository" />
      </div>
    </template>
  </PageTemplateComponent>
</template>
