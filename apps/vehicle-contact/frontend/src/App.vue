<script setup>
import { provide, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { accountSecurityRepositoryKey } from './application/auth/account-security-port.js'
import { auditRepositoryKey } from './application/audit/audit-port.js'
import { userActivityRepositoryKey } from './application/audit/user-activity-port.js'
import { campaignAdministrationRepositoryKey } from './application/campaigns/campaign-administration-port.js'
import { organizationAdministrationRepositoryKey } from './application/organizations/organization-administration-port.js'
import { qrGovernanceRepositoryKey } from './application/qr/qr-governance-port.js'
import { retentionRepositoryKey } from './application/retention/retention-port.js'
import { registrationReviewRepositoryKey } from './application/registrations/registration-review-port.js'
import { publicRegistrationRepositoryKey, registrationIntakeRepositoryKey } from './application/registrations/registration-intake-port.js'
import { registrationReferenceRepositoryKey } from './application/reference-data/registration-reference-port.js'
import { systemSettingsRepositoryKey } from './application/settings/system-settings-port.js'
import { systemLifecycleRepositoryKey } from './application/settings/system-lifecycle-port.js'
import { vehicleSearchRepositoryKey } from './application/vehicles/vehicle-search-port.js'
import { vehicleDetailRepositoryKey } from './application/vehicles/vehicle-detail-port.js'
import { changeReviewRepositoryKey } from './application/vehicles/change-review-port.js'
import { myVehiclesRepositoryKey } from './application/vehicles/my-vehicles-port.js'
import { vehicleRegistryRepositoryKey } from './application/vehicles/vehicle-registry-port.js'
import { vehicleMaintenanceRepositoryKey } from './application/vehicles/vehicle-maintenance-port.js'
import { qrResolveRepositoryKey } from './application/vehicles/qr-resolve-port.js'
import { qrScannerKey } from './application/scanner/qr-scanner-port.js'
import { userDirectoryRepositoryKey } from './application/users/user-directory-port.js'
import { createCoreVehicleSearchRepository } from './infrastructure/vehicles/core-vehicle-search-repository.js'
import { createCoreVehicleDetailRepository } from './infrastructure/vehicles/core-vehicle-detail-repository.js'
import { createCoreChangeReviewRepository } from './infrastructure/vehicles/core-change-review-repository.js'
import { createCoreMyVehiclesRepository } from './infrastructure/vehicles/core-my-vehicles-repository.js'
import { createCoreVehicleRegistryRepository } from './infrastructure/vehicles/core-vehicle-registry-repository.js'
import { createCoreVehicleMaintenanceRepository } from './infrastructure/vehicles/core-vehicle-maintenance-repository.js'
import { createCoreQrResolveRepository } from './infrastructure/vehicles/core-qr-resolve-repository.js'
import { createHtml5QrCodeScannerAdapter } from './infrastructure/scanner/html5-qrcode-scanner-adapter.js'
import { lazyPhotoProcessor, lazyQrImageRenderer, lazyRollPdfBuilder, preloadQrImageRenderer } from './infrastructure/media/lazy-media.js'
import { photoProcessorKey } from './application/media/photo-processor-port.js'
import { qrImageKey } from './application/qr/qr-image-port.js'
import { rollPdfKey } from './application/qr/roll-pdf-port.js'
import { createCoreUserDirectoryRepository } from './infrastructure/users/core-user-directory-repository.js'
import { createCoreAccountSecurityRepository } from './infrastructure/auth/core-account-security-repository.js'
import { createCoreAuditRepository } from './infrastructure/audit/core-audit-repository.js'
import { createCoreUserActivityRepository } from './infrastructure/audit/core-user-activity-repository.js'
import { createCoreCampaignAdministrationRepository } from './infrastructure/campaigns/core-campaign-administration-repository.js'
import { createCoreOrganizationAdministrationRepository } from './infrastructure/organizations/core-organization-administration-repository.js'
import { createCoreQrGovernanceRepository } from './infrastructure/qr/core-qr-governance-repository.js'
import { createCoreRetentionRepository } from './infrastructure/retention/core-retention-repository.js'
import { createCoreRegistrationReviewRepository } from './infrastructure/registrations/core-registration-review-repository.js'
import { createCoreRegistrationIntakeRepository } from './infrastructure/registrations/core-registration-intake-repository.js'
import { createCoreRegistrationReferenceRepository } from './infrastructure/reference-data/core-registration-reference-repository.js'
import { createCoreSystemSettingsRepository } from './infrastructure/settings/core-system-settings-repository.js'
import { createCoreSystemLifecycleRepository } from './infrastructure/settings/core-system-lifecycle-repository.js'
import { createCoreSystemMaintenanceRepository } from './infrastructure/settings/core-system-maintenance-repository.js'
import { useMaintenanceStore } from './stores/maintenance.js'
import { useSessionStore } from './stores/session.js'
import { useRegistrationReferenceStore } from './stores/registration-reference.js'
import { useUiStore } from './stores/ui.js'
useUiStore()
const session = useSessionStore()
// F12: the server refused the session while in use → back to sign-in (the reload path does the same in the router guard)
const router = useRouter()
const route = useRoute()
watch(() => session.sessionExpiredAt, (at) => {
  if (!at || route.name === 'sign-in' || !route.matched.some((r) => r.meta?.requiresAuth)) return
  router.replace({ name: 'sign-in', query: { reason: 'session-expired', redirect: route.fullPath } })
})
// VC-ADR-083: the server answered MAINTENANCE_MODE → the maintenance screen (it returns by itself when the system opens)
useMaintenanceStore().configure(createCoreSystemMaintenanceRepository({ callPublicOperation: session.callPublic, callOperation: session.callProtected }))
watch(() => session.maintenanceHitAt, (at) => {
  if (!at || route.name === 'maintenance') return
  router.replace({ name: 'maintenance', query: route.name === 'sign-in' ? {} : { redirect: route.fullPath } })
})
const referenceData = useRegistrationReferenceStore()
const registrationReferenceRepository = createCoreRegistrationReferenceRepository({ callOperation: session.callProtected })
referenceData.configure(registrationReferenceRepository)
provide(registrationReferenceRepositoryKey, registrationReferenceRepository)
watch(
  () => [session.authenticated, session.sessionVerified, session.session?.userId, session.transport, session.endpoint],
  ([authenticated, verified, userId, transport, endpoint]) => {
    if (!authenticated) { referenceData.clear(); return }
    if (!verified || !userId) return
    referenceData.ensureLoaded({ userId, transport, endpoint }).catch(() => {})
  },
  { immediate: true },
)
watch(
  () => [session.authenticated, session.sessionVerified, session.transport, session.endpoint],
  ([authenticated, verified]) => { if (authenticated && verified) session.loadReleaseInfo() },
  { immediate: true },
)
provide(vehicleSearchRepositoryKey, createCoreVehicleSearchRepository({
  callOperation: session.callProtected,
}))
provide(vehicleDetailRepositoryKey, createCoreVehicleDetailRepository({ callOperation: session.callProtected }))
provide(changeReviewRepositoryKey, createCoreChangeReviewRepository({ callOperation: session.callProtected }))
provide(myVehiclesRepositoryKey, createCoreMyVehiclesRepository({ callOperation: session.callProtected }))
provide(vehicleRegistryRepositoryKey, createCoreVehicleRegistryRepository({ callOperation: session.callProtected }))
provide(vehicleMaintenanceRepositoryKey, createCoreVehicleMaintenanceRepository({ callOperation: session.callProtected }))
provide(qrResolveRepositoryKey, createCoreQrResolveRepository({
  callOperation: session.callProtected,
}))
provide(qrScannerKey, createHtml5QrCodeScannerAdapter())
provide(photoProcessorKey, lazyPhotoProcessor)
provide(qrImageKey, lazyQrImageRenderer)
provide(rollPdfKey, lazyRollPdfBuilder) // VC-ADR-070 PR 3
preloadQrImageRenderer()
provide(userDirectoryRepositoryKey, createCoreUserDirectoryRepository({
  callOperation: session.callProtected,
}))
provide(accountSecurityRepositoryKey, createCoreAccountSecurityRepository({ callOperation: session.callProtected }))
provide(organizationAdministrationRepositoryKey, createCoreOrganizationAdministrationRepository({ callOperation: session.callProtected }))
provide(campaignAdministrationRepositoryKey, createCoreCampaignAdministrationRepository({ callOperation: session.callProtected }))
provide(systemSettingsRepositoryKey, createCoreSystemSettingsRepository({ callOperation: session.callProtected }))
provide(systemLifecycleRepositoryKey, createCoreSystemLifecycleRepository({ callOperation: session.callProtected }))
provide(qrGovernanceRepositoryKey, createCoreQrGovernanceRepository({ callOperation: session.callProtected }))
provide(retentionRepositoryKey, createCoreRetentionRepository({ callOperation: session.callProtected }))
provide(registrationReviewRepositoryKey, createCoreRegistrationReviewRepository({ callOperation: session.callProtected }))
// VC-ADR-071: staff intake sends the session (the server keeps the staff rules for it; without a session = the public path)
provide(registrationIntakeRepositoryKey, createCoreRegistrationIntakeRepository({ callPublicOperation: session.callProtected }))
provide(publicRegistrationRepositoryKey, createCoreRegistrationIntakeRepository({ callPublicOperation: session.callPublic }))
provide(auditRepositoryKey, createCoreAuditRepository({ callOperation: session.callProtected }))
provide(userActivityRepositoryKey, createCoreUserActivityRepository({ callOperation: session.callProtected })) // UC-ADMIN-13
</script>
<template><RouterView /></template>
