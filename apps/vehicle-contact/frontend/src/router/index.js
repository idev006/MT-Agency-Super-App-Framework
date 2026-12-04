import { createRouter, createWebHashHistory } from 'vue-router'
import { pinia } from '../app/pinia.js'
import { useSessionStore } from '../stores/session.js'
import SignInView from '../views/SignInView.vue'
import AppShell from '../layouts/AppShell.vue'
import DashboardView from '../views/DashboardView.vue'
// P1 (2026-11-29): every page below loads on first visit (own chunk); sign-in, shell and dashboard stay in the first download
const AboutPage = () => import('../pages/AboutPage.vue')
const VehicleSearchPage = () => import('../pages/VehicleSearchPage.vue')
const VehicleDetailPage = () => import('../pages/VehicleDetailPage.vue')
const VehicleMaintenancePage = () => import('../pages/VehicleMaintenancePage.vue')
const QrResolvePage = () => import('../pages/QrResolvePage.vue')
const RegistrationReviewPage = () => import('../pages/RegistrationReviewPage.vue')
const ChangeReviewPage = () => import('../pages/ChangeReviewPage.vue')
const MyVehiclesPage = () => import('../pages/MyVehiclesPage.vue')
const VehicleRegistryPage = () => import('../pages/VehicleRegistryPage.vue')
const RegistrationIntakePage = () => import('../pages/RegistrationIntakePage.vue')
const ForbiddenPage = () => import('../pages/ForbiddenPage.vue')
const UserDirectoryPage = () => import('../pages/UserDirectoryPage.vue')
const AccountSecurityPage = () => import('../pages/AccountSecurityPage.vue')
const OrganizationAdministrationPage = () => import('../pages/OrganizationAdministrationPage.vue')
const CampaignAdministrationPage = () => import('../pages/CampaignAdministrationPage.vue')
const QrGovernancePage = () => import('../pages/QrGovernancePage.vue')
const QrPrintPage = () => import('../pages/QrPrintPage.vue')
const QrStickerLandingPage = () => import('../pages/QrStickerLandingPage.vue')
const SystemSettingsPage = () => import('../pages/SystemSettingsPage.vue')
const RetentionApprovalPage = () => import('../pages/RetentionApprovalPage.vue')
const AuditReviewPage = () => import('../pages/AuditReviewPage.vue')

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/signin', name: 'sign-in', component: SignInView, meta: { title: 'เข้าสู่ระบบ', public: true } },
    {
      path: '/app', component: AppShell, meta: { requiresAuth: true },
      children: [
        { path: 'dashboard', name: 'dashboard', component: DashboardView, meta: { title: 'ภาพรวม' } },
        { path: 'about', name: 'about', component: AboutPage, meta: { title: 'เกี่ยวกับระบบ' } },
        { path: 'connection', redirect: { name: 'about' } },
        { path: 'vehicles/search', name: 'vehicle-search', component: VehicleSearchPage, meta: { title: 'ค้นหายานพาหนะ', requiredPermissions: ['vehicle.lookup'] } },
        { path: 'vehicles/detail/:vehicleId', name: 'vehicle-detail', component: VehicleDetailPage, meta: { title: 'รายละเอียดยานพาหนะ', requiredPermissions: ['vehicle.lookup'] } },
        { path: 'vehicles/maintenance/:vehicleId', name: 'vehicle-maintenance', component: VehicleMaintenancePage, meta: { title: 'แก้ไขข้อมูลยานพาหนะ', requiredPermissions: ['vehicle.update'] } },
        { path: 'vehicles/qr', name: 'qr-resolve', component: QrResolvePage, meta: { title: 'ตรวจสอบ QR ยานพาหนะ', requiredPermissions: ['vehicle.lookup'] } },
        { path: 'registrations/new', name: 'registration-intake', component: RegistrationIntakePage, meta: { title: 'รับลงทะเบียนยานพาหนะ', requiredPermissions: ['vehicle.registration.approve'] } },
        { path: 'registrations/review', name: 'registration-review', component: RegistrationReviewPage, meta: { title: 'ตรวจสอบการลงทะเบียน', requiredPermissions: ['vehicle.registration.approve'] } },
        { path: 'vehicles/changes/review', name: 'change-review', component: ChangeReviewPage, meta: { title: 'ตรวจสอบคำขอเปลี่ยนแปลง', requiredPermissions: ['vehicle.change.approve'] } },
        { path: 'vehicles/mine', name: 'my-vehicles', component: MyVehiclesPage, meta: { title: 'ยานพาหนะของฉัน', requiredPermissions: ['vehicle.change.submit'] } },
        { path: 'vehicles/registry', name: 'vehicle-registry', component: VehicleRegistryPage, meta: { title: 'ทะเบียนยานพาหนะที่อนุมัติ', requiredPermissions: ['vehicle.list'] } },
        { path: 'forbidden', name: 'forbidden', component: ForbiddenPage, meta: { title: 'ไม่มีสิทธิ์เปิดงาน' } },
        { path: 'admin/users', name: 'user-directory', component: UserDirectoryPage, meta: { title: 'ผู้ใช้และสิทธิ์', requiredPermissions: ['users.manage'] } },
        { path: 'account/security', name: 'account-security', component: AccountSecurityPage, meta: { title: 'บัญชีและความปลอดภัย', requiredPermissions: ['session.authenticated'] } },
        { path: 'admin/organizations', name: 'organization-administration', component: OrganizationAdministrationPage, meta: { title: 'หน่วยงาน', requiredPermissions: ['organizations.read'] } },
        { path: 'admin/campaigns', name: 'campaign-administration', component: CampaignAdministrationPage, meta: { title: 'แคมเปญลงทะเบียน', requiredPermissions: ['campaigns.manage'] } },
        { path: 'admin/qr-print', name: 'qr-print', component: QrPrintPage, meta: { title: 'พิมพ์ QR', requiredPermissions: ['qr.manage', 'vehicle.list'] } },
        { path: 'admin/qr', name: 'qr-governance', component: QrGovernancePage, meta: { title: 'จัดการ QR', requiredPermissions: ['qr.manage'] } },
        { path: 'admin/settings', name: 'system-settings', component: SystemSettingsPage, meta: { title: 'ตั้งค่าระบบ', requiredPermissions: ['system.settings.read'] } },
        { path: 'admin/retention', name: 'retention-approval', component: RetentionApprovalPage, meta: { title: 'การเก็บรักษาข้อมูล', requiredPermissions: ['retention.read'] } },
        { path: 'admin/audit', name: 'audit-review', component: AuditReviewPage, meta: { title: 'ตรวจสอบ Audit', requiredPermissions: ['audit.read'] } },
      ],
    },
    // VC-ADR-031: the stable, shareable campaign link. Today it opens the staff intake page with the
    // code pre-filled (sign-in first); a public registrant page can replace the target later without
    // changing links already printed or shared.
    // VC-ADR-032 (A): a scanned sticker opens <app>#/q/<code>: a public page that says what the sticker is
    // (no API call); officers sign in and land on the QR check page, which resolves the code.
    { path: '/q/:code', name: 'qr-link', component: QrStickerLandingPage, meta: { title: 'QR ยานพาหนะ', public: true } },
    // VC-ADR-071: staff with the permission → the staff intake page; anyone else → the public form (no sign-in)
    { path: '/register', name: 'campaign-link', component: () => import('../views/CampaignLinkView.vue'), meta: { title: 'ขอลงทะเบียนยานพาหนะ', public: true } },
    // VC-ADR-071 PR 3 (UC-REG-04): the submitter checks his request (no sign-in)
    { path: '/register/status', name: 'registration-status', component: () => import('../views/RegistrationStatusView.vue'), meta: { title: 'ตรวจสถานะคำขอลงทะเบียน', public: true } },
    // VC-ADR-086 PR 2 (UC-OWNER-02): the owner opens his own account / sets a new password (no sign-in)
    { path: '/owner/activate', name: 'owner-activate', component: () => import('../views/OwnerActivateView.vue'), meta: { title: 'เปิดใช้บัญชีเจ้าของรถ', public: true } },
    // VC-ADR-083 (UC-ADMIN-12): the system is closed for maintenance and this user is not a SYSTEM_ADMIN
    { path: '/maintenance', name: 'maintenance', component: () => import('../views/MaintenanceView.vue'), meta: { title: 'ปิดปรับปรุงระบบ', public: true } },
    { path: '/', redirect: { name: 'dashboard' } },
    { path: '/:pathMatch(.*)*', redirect: { name: 'dashboard' } },
  ],
})

router.beforeEach(async (to) => {
  const auth = useSessionStore(pinia)
  if (to.meta.requiresAuth) {
    if (!auth.authenticated) return { name: 'sign-in', query: { redirect: to.fullPath } }
    if (!(await auth.restoreSession())) return { name: 'sign-in', query: { reason: 'session-expired' } }
    if (auth.session?.mustChangePassword && to.name !== 'account-security') {
      return { name: 'account-security', query: { reason: 'password-change-required' } }
    }
    const required = Array.isArray(to.meta.requiredPermissions) ? to.meta.requiredPermissions : []
    if (required.some((permission) => !auth.permissions.includes(permission))) return { name: 'forbidden' }
  }
  if (to.name === 'sign-in' && auth.authenticated && await auth.restoreSession()) {
    return { name: auth.session?.mustChangePassword ? 'account-security' : 'dashboard' }
  }
  return true
})

router.afterEach((to) => {
  document.title = `${to.meta.title || 'P6 Vehicle Contact'} — P6 Vehicle Contact`
})
