// In-memory mock of the P6VC v1 API envelope for E2E. Shapes follow the frontend repositories' contracts;
// permissions come from the backend's own ROLE_PERMISSIONS so roles never drift. Data is synthetic and
// deliberately includes long Thai names and 64-char ids to exercise the table rules.
import { ROLE_PERMISSIONS } from '../../backend/core/src/lib/application/security/SessionService.js'
import { DEFAULT_STICKER_CATEGORIES, resolveSticker, stickerInk } from '../../backend/core/src/lib/domain/policies/StickerCategoryPolicy.js'
import { defaultLogPolicy, logPolicyList, parseLogPolicy } from '../../backend/core/src/lib/domain/policies/LogPolicy.js'
import { DEFAULT_PHOTO_POLICY, parsePhotoPolicy } from '../../backend/core/src/lib/domain/policies/PhotoPolicy.js'
import { parseRejectedDays } from '../../backend/core/src/lib/domain/policies/RejectedRetentionPolicy.js'
import { LIMIT_DEFAULTS, parseLimits } from '../../backend/core/src/lib/domain/policies/LifecyclePolicy.js'
import { STICKER_PRINT_DEFAULTS, parseStickerPrint } from '../../backend/core/src/lib/domain/policies/StickerPrintPolicy.js'
import { PUBLIC_DEFAULTS, parsePublicRegistration } from '../../backend/core/src/lib/domain/policies/PublicRegistrationPolicy.js'
export const PUBLIC_CAMPAIGN = 'c'.repeat(64) // VC-ADR-071: the campaign of the public-path E2E

const CODE = (n) => n.toString(16).padStart(2, '0').repeat(32)
const at = (m) => new Date(Date.UTC(2026, 10, 25, 4, 0) + m * 60000).toISOString()
const page = (items, p) => {
  const pageSize = p.pageSize || 10, current = p.page || 1
  return { items: items.slice((current - 1) * pageSize, current * pageSize), total: items.length, page: current, pageSize, totalPages: Math.ceil(items.length / pageSize) }
}

export function createMockApi({ roles = ['SYSTEM_ADMIN', 'REGISTRATION_ADMIN'] } = {}) {
  const permissions = [...new Set(roles.flatMap((r) => ROLE_PERMISSIONS[r] || []))]
  const orgs = [
    { organization_id: 'o1', name: 'สถานีตำรวจภูธรเมืองนครราชสีมา จังหวัดนครราชสีมา', org_type: 'POLICE', parent_id: '', status: 'ACTIVE' },
    { organization_id: 'o2', name: 'สภ.ปากช่อง', org_type: 'POLICE', parent_id: 'o1', status: 'ACTIVE' },
    { organization_id: 'o3', name: 'บริษัทรักษาความปลอดภัยตัวอย่างจำกัด (มหาชน) สาขาภาคตะวันออกเฉียงเหนือ', org_type: 'EXTERNAL', parent_id: '', status: 'ACTIVE' },
    { organization_id: 'o4', name: 'หน่วยงานเดิม', org_type: 'POLICE', parent_id: '', status: 'DISABLED' },
  ]
  // VC-ADR-063: DEV default — not initialized, the test-data reset available; a test may change it before opening the page
  let rejectedDays = 90
  let lifecycleLimits = { ...LIMIT_DEFAULTS }
  let stickerPrint = STICKER_PRINT_DEFAULTS
  let publicRegistration = { ...PUBLIC_DEFAULTS }
  const publicRequests = []
  let dataLifecycle = { pendingExpireEnabled: false, pendingExpireDays: 30, approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: false }
  let uploads = 0
  const PUBLIC_REFERENCES = { mode: 'ADVISORY', version: 'ref-e2e', organizations: [{ code: 'org-1', label: 'สภ.เมืองนครราชสีมา' }],
    lists: { provinces: [{ code: '30', label: 'นครราชสีมา' }], plateTypes: [{ code: 'PRIVATE', label: 'รถส่วนบุคคล' }], vehicleTypes: [{ code: 'SEDAN', label: 'รถเก๋ง' }],
      relationships: [{ code: 'OWNER', label: 'เจ้าของรถ' }], brands: [{ code: 'TOYOTA', label: 'Toyota' }], models: [], colors: [{ code: 'WHITE', label: 'ขาว' }] } }
  const lifecycle = { init: { status: 'NOT_INITIALIZED', at: '', runLabel: '', backupUri: '' }, testDataReset: { available: true, reason: '' } }
  // VC-ADR-068 B5: the system mode and the data-owner lifecycle (the e2e admin IS the data owner unless a test says not)
  const life = { mode: 'PREPARED', owner: true, ownerEmail: '', statusCalls: 0, run: null, rateLimitedUntil: '' }
  // VC-ADR-078 PR 5 (UC-ADMIN-10): the whole-system restore plan of the complete set 20261203
  const restorePlan = (p) => (p.setId !== '20261203' ? { error: 'BACKUP_SET_INCOMPLETE' } : { kind: 'RESTORE', mode: life.mode, phrase: 'กู้ข้อมูลทั้งระบบ', planDigest: 'r'.repeat(64),
    setId: p.setId, writes: 132, createTotal: 1, replaceTotal: 0, deleteTotal: 2, notInSet: [],
    tables: [{ table: 'vc_users', backupRows: 9, create: 0, replace: 0, delete: 1, same: 8, kept: 1, expected: 9 }, { table: 'vc_vehicles', backupRows: 121, create: 1, replace: 0, delete: 1, same: 120, kept: 0, expected: 121 }],
    usersOnline: 3, allowed: true, nextAllowedAt: '', maskedEmail: 'Gmail ของเจ้าของ Apps Script', running: false })
  const owner = (fn) => (p) => (life.owner ? fn(p) : { error: 'FORBIDDEN' })
  // VC-ADR-079: backup + restore are any SYSTEM_ADMIN; the Init kinds stay the data owner
  const admin = (fn) => (p) => (roles.includes('SYSTEM_ADMIN') ? fn(p) : { error: 'FORBIDDEN' })
  const byKind = (fn) => (p) => (p.kind === 'RESTORE' ? admin(fn) : owner(fn))(p)
  const byRun = (fn) => (p) => (['RESTORE', 'BACKUP'].includes(life.run?.kind) && p.runId === life.run.runId ? admin(fn) : owner(fn))(p)
  const orgName = (id) => orgs.find((o) => o.organization_id === id)?.name || ''
  const users = [
    { userId: 'u-admin', username: 'e2e_admin', displayName: 'ผู้ดูแลระบบทดสอบ', organizationId: '', status: 'ACTIVE', roles: ['SYSTEM_ADMIN', 'REGISTRATION_ADMIN'] },
    ...Array.from({ length: 14 }, (_, i) => ({ userId: `u${i}`, username: `staff_${String(i).padStart(2, '0')}`, displayName: i === 3 ? 'ร้อยตำรวจเอกสมชายผู้มีชื่อยาวมากเป็นพิเศษ เพื่อทดสอบการตัดบรรทัด' : `เจ้าหน้าที่ ${i}`,
      organizationId: i % 3 ? 'o2' : 'o1', status: i % 5 === 4 ? 'SUSPENDED' : 'ACTIVE', roles: i % 4 === 0 ? ['REGISTRATION_ADMIN'] : ['STAFF'] })),
  ]
  const campaigns = [
    { campaignId: 'c1', name: 'ลงทะเบียนรถ สภ.ปากช่อง ธันวาคม 2569', startsAt: at(-600), endsAt: at(60 * 24 * 20), maxSubmissions: 200, submittedCount: 37, status: 'ACTIVE', state: 'OPEN', campaignToken: CODE(201) },
    { campaignId: 'c2', name: 'แคมเปญล่วงหน้า', startsAt: at(60 * 24 * 3), endsAt: at(60 * 24 * 30), maxSubmissions: 50, submittedCount: 0, status: 'ACTIVE', state: 'UPCOMING', campaignToken: CODE(202) },
    { campaignId: 'c3', name: 'แคมเปญเก่า', startsAt: at(-60 * 24 * 60), endsAt: at(-60 * 24 * 30), maxSubmissions: 10, submittedCount: 10, status: 'ACTIVE', state: 'ENDED', campaignToken: CODE(203) },
  ]
  const vehicles = [
    { vehicleId: 'v1', plate: 'กข1234', province: '30', status: 'ACTIVE', vehicleType: 'RY01', brand: 'TOYOTA', model: 'Yaris Ativ', color: 'WHITE', colorLabel: 'ขาว', vehicleTypeLabel: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน', createdAt: at(-120), version: 3, qr: 'READY', stickerCategory: 'GENERAL_OFFICER' },
    { vehicleId: 'v2', plate: '1กก9999', province: '10', status: 'ACTIVE', vehicleType: 'RY03', brand: 'HONDA', model: 'Wave 110i', color: 'RED', colorLabel: 'แดง', vehicleTypeLabel: 'รถจักรยานยนต์ส่วนบุคคล', createdAt: at(-90), version: 1, qr: 'REISSUE_NEEDED' },
    { vehicleId: 'v3', plate: 'ฮฮ7', province: '30', status: 'ACTIVE', vehicleType: 'RY01', brand: 'BYD', model: 'Dolphin', color: 'GREY', colorLabel: 'เทา', vehicleTypeLabel: 'รถยนต์นั่งส่วนบุคคลไม่เกิน 7 คน', createdAt: at(-30), version: 1, qr: 'NO_ACTIVE_QR' },
  ]
  const qrCode = { v1: CODE(171) }
  // VC-ADR-042: unit + print state per vehicle (the print page filters)
  const printInfo = { v1: { organizationId: 'o2', qrPrintState: 'NOT_PRINTED', qrPrintedAt: '' }, v2: { organizationId: 'o1', qrPrintState: 'NOT_PRINTED', qrPrintedAt: '' },
    v3: { organizationId: 'o2', qrPrintState: 'NOT_PRINTED', qrPrintedAt: '' } }
  const revokedCode = CODE(172) // a sticker whose QR was replaced
  const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const calls = []
  // VC-ADR-038: the configurable person types (system.config) and each vehicle's resolved sticker
  let stickerConfig = DEFAULT_STICKER_CATEGORIES.map((c) => ({ ...c }))
  const withInk = (list) => list.map((c) => ({ ...c, ink: stickerInk(c.hex) }))
  const sticker = (v) => resolveSticker(v.stickerCategory || '', stickerConfig)
  // VC-ADR-040: the log policy uses the backend's own rules
  let logPolicy = defaultLogPolicy()
  let photoPolicy = DEFAULT_PHOTO_POLICY
  const logView = () => ({ log_policy: logPolicyList(logPolicy), log_counts: { LOOKUP: 1240, CONTACT: 310, PHOTO: 0, CHANGE: 474, LOGIN: 98 } })

  const detail = (v, withAdmin) => ({
    vehicleId: v.vehicleId, plate: v.plate, province: v.province, status: v.status, vehicleType: v.vehicleType, plateType: 'STANDARD',
    brand: v.brand, model: v.model, color: v.color, labels: { vehicleType: v.vehicleTypeLabel, color: v.colorLabel, plateType: 'ป้ายทะเบียนปกติ' },
    organization: { id: 'o2', name: orgName('o2') }, registeredAt: v.createdAt, updatedAt: at(-10), version: v.version,
    stickerCategory: v.stickerCategory || '', sticker: sticker(v), stickerCategories: withInk(stickerConfig.filter((c) => c.active)),
    qr: { active: v.qr !== 'NO_ACTIVE_QR', issuedAt: v.createdAt },
    contacts: [{ name: 'นายทดสอบ ระบบ', phone: '+66800000001', relationship: 'OWNER', isPrimary: true, verifiedAt: v.createdAt },
      { name: 'นางสาวผู้ประสานงานสำรอง ที่มีชื่อยาว', phone: '+66800000002', relationship: 'FAMILY', isPrimary: false, verifiedAt: v.createdAt }],
    photos: ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'FRONT_ANGLE'].map((slot, i) => ({ photoId: `${v.vehicleId}-p${i}`, slot, mimeType: 'image/png', createdAt: v.createdAt })),
    history: [
      { audit_id: 'h1', action: 'REGISTRATION_APPROVED', redacted_summary: 'REGISTRATION_APPROVED', created_at: v.createdAt },
      { audit_id: 'h2', action: 'CONTACT_UPDATED', redacted_summary: 'CONTACT_UPDATED', created_at: at(-20) },
      { audit_id: 'h3', action: 'VEHICLE_UPDATED', redacted_summary: 'VEHICLE_UPDATED', created_at: at(-10) },
    ],
    ...(withAdmin ? {
      owner: { name: 'นายทดสอบ ระบบ' }, createdByName: 'ผู้ดูแลระบบทดสอบ', updatedByName: 'เจ้าหน้าที่ 1',
      registration: { status: 'APPROVED', submittedAt: at(-130), reviewedAt: v.createdAt, reviewedByName: 'ผู้ดูแลระบบทดสอบ', campaignName: campaigns[0].name, viaCampaign: true },
      changeRequests: [{ status: 'APPROVED', submittedAt: at(-25), submittedByName: 'นายทดสอบ ระบบ', reviewedAt: at(-20), reviewedByName: 'เจ้าหน้าที่ 1', fields: ['contactName', 'contactPhone'] }],
      retention: null,
      accessLog: Array.from({ length: 6 }, (_, i) => ({ at: at(-i * 7), actorName: i % 2 ? 'เจ้าหน้าที่ 1' : 'ผู้ดูแลระบบทดสอบ', source: ['DETAIL', 'LOOKUP', 'QR'][i % 3], result: 'FOUND', ip: i === 5 ? '' : '198.51.100.' + (10 + i) })),
    } : {}),
  })

  const handlers = {
    'auth.login': (p) => (p.username && p.password ? { sessionToken: 'e'.repeat(64), expiresAt: at(480), mustChangePassword: false } : { error: 'INVALID_CREDENTIALS' }),
    'auth.session': () => ({ userId: 'u-admin', displayName: 'ผู้ดูแลระบบทดสอบ', organizationId: '', roles, permissions, expiresAt: at(480), mustChangePassword: false }),
    'auth.logout': () => ({ loggedOut: true }),
    'users.list': (p) => {
      let rows = users.map((u) => ({ ...u, organizationName: orgName(u.organizationId) }))
      if (p.status) rows = rows.filter((u) => u.status === p.status)
      if (p.role) rows = rows.filter((u) => u.roles.includes(p.role))
      if (p.q) rows = rows.filter((u) => [u.displayName, u.username, u.organizationName].join(' ').toLowerCase().includes(p.q.toLowerCase()))
      return page(rows, p)
    },
    'organizations.list': (p) => {
      let rows = orgs.map((o) => ({ ...o, parentName: orgName(o.parent_id) }))
      if (p.status) rows = rows.filter((o) => o.status === p.status)
      if (p.type) rows = rows.filter((o) => o.org_type === p.type)
      if (p.q) rows = rows.filter((o) => o.name.includes(p.q))
      return page(rows, p)
    },
    'campaigns.list': (p) => {
      let rows = campaigns
      if (p.state === 'CURRENT') rows = rows.filter((c) => ['OPEN', 'UPCOMING'].includes(c.state))
      else if (p.state) rows = rows.filter((c) => c.state === p.state)
      return page(rows, p)
    },
    'system.config.get': () => ({ idle_timeout_minutes: '30', retention_days: '365', sticker_categories: withInk(stickerConfig), ...logView(), photo_policy: photoPolicy, systemLifecycle: lifecycle, rejected_request_days: rejectedDays, lifecycle_limits: lifecycleLimits, sticker_print: stickerPrint, public_registration: publicRegistration, data_lifecycle: dataLifecycle }),
    'system.config.update': (p) => {
      if (p.values?.sticker_categories) stickerConfig = p.values.sticker_categories.map((c) => ({ ...c, hex: c.hex.toLowerCase() }))
      if (p.values?.log_policy) { try { logPolicy = parseLogPolicy(p.values.log_policy) } catch (e) { return { error: e.message } } }
      // VC-ADR-055: the server's own photo-policy rules
      if (p.values?.photo_policy) { try { photoPolicy = parsePhotoPolicy(p.values.photo_policy) } catch (e) { return { error: e.message } } }
      // VC-ADR-065: the server's own rule for the days a rejected request is kept
      // VC-ADR-068: the server's own rule for the Init press limits
      if (p.values && 'lifecycle_limits' in p.values) { try { lifecycleLimits = { ...parseLimits(p.values.lifecycle_limits) } } catch { return { error: 'INVALID_REQUEST' } } }
      if (p.values && 'public_registration' in p.values) { try { publicRegistration = { ...parsePublicRegistration(p.values.public_registration) } } catch { return { error: 'INVALID_REQUEST' } } }
      if (p.values && 'sticker_print' in p.values) { try { stickerPrint = parseStickerPrint(p.values.sticker_print, [...new Set(stickerConfig.filter((c) => c.active).map((c) => c.size))]) } catch { return { error: 'INVALID_REQUEST' } } }
      // VC-ADR-073: the data lifecycle (pending requests expire), same ranges as the server
      if (p.values && 'data_lifecycle' in p.values) { const v = p.values.data_lifecycle
        const w = { approvedTrimEnabled: false, approvedTrimDays: 30, cancelledDeleteEnabled: false, ...v }
        if (!v || typeof w.pendingExpireEnabled !== 'boolean' || typeof w.approvedTrimEnabled !== 'boolean' || typeof w.cancelledDeleteEnabled !== 'boolean' || ![w.pendingExpireDays, w.approvedTrimDays].every((d) => Number.isSafeInteger(d) && d >= 7 && d <= 365) || Object.keys(w).length !== 5) return { error: 'INVALID_REQUEST' }
        dataLifecycle = w }
      if (p.values && 'rejected_request_days' in p.values) { try { rejectedDays = parseRejectedDays(p.values.rejected_request_days) } catch { return { error: 'INVALID_REQUEST' } } }
      return { idle_timeout_minutes: '30', retention_days: '365', sticker_categories: withInk(stickerConfig), ...logView(), photo_policy: photoPolicy, systemLifecycle: lifecycle, rejected_request_days: rejectedDays, lifecycle_limits: lifecycleLimits, sticker_print: stickerPrint, public_registration: publicRegistration, data_lifecycle: dataLifecycle }
    },
    // VC-ADR-039 system reset (mock: counts from the mock data; execute empties the vehicle list)
    'system.mode': () => ({ mode: life.mode }),
    'system.ownerEmail.get': owner(() => ({ isSet: Boolean(life.ownerEmail), maskedEmail: life.ownerEmail || 'Gmail ของเจ้าของ Apps Script' })),
    'system.ownerEmail.requestChange': owner((p) => (p.password !== 'e2e-password-123' ? { error: 'INVALID_CREDENTIALS' }
      : { expiresAt: new Date(Date.now() + 600000).toISOString(), maskedOld: 'Gmail ของเจ้าของ Apps Script', maskedNew: 'n***@example.org' })),
    'system.ownerEmail.confirmChange': owner((p) => (p.oldCode === '111111' && p.newCode === '222222' ? (life.ownerEmail = 'n***@example.org', { changed: true, maskedEmail: 'n***@example.org' }) : { error: 'LIFECYCLE_CODE_INVALID' })),
    'system.lifecycle.preview': byKind((p) => (p.kind === 'RESTORE' ? restorePlan(p) : { kind: p.kind, mode: life.mode, phrase: life.mode === 'PRODUCTION' ? 'ลบข้อมูลจริงทั้งหมด' : p.kind === 'DEMO' ? 'เตรียมข้อมูลนำเสนอ' : 'เริ่มใช้งานจริง',
      planDigest: 'f'.repeat(64), toDelete: { vc_vehicles: 12, vc_registration_requests: 4, vc_sessions: 2 }, deleteTotal: 18,
      keptOrganizations: ['สภ.ปากช่อง'], deletedOrganizations: ['หน่วยงานเดิม'], warnings: [],
      demoSet: p.kind === 'DEMO' ? { organizations: 3, accounts: 6, vehicles: 20, pendingRegistrations: 3, changeRequests: 2, campaigns: 1, photos: 4 } : null,
      backup: life.mode === 'PRODUCTION', keepAudit: life.mode === 'PRODUCTION', usersOnline: 3, allowed: !life.rateLimitedUntil, nextAllowedAt: life.rateLimitedUntil,
      maskedEmail: 'Gmail ของเจ้าของ Apps Script', running: false })),
    'system.lifecycle.requestCode': byKind((p) => (p.password !== 'e2e-password-123' ? { error: 'INVALID_CREDENTIALS' } : { expiresAt: new Date(Date.now() + 600000).toISOString(), maskedEmail: 'Gmail ของเจ้าของ Apps Script' })),
    'system.lifecycle.start': byKind((p) => {
      if (p.code !== '123456') return { error: 'LIFECYCLE_CODE_INVALID' }
      if (p.kind === 'RESTORE' && (p.setId !== '20261203' || p.confirmation !== 'กู้ข้อมูลทั้งระบบ')) return { error: 'LIFECYCLE_CONFIRMATION_INVALID' }
      life.run = { runId: 'run-e2e-0001', kind: p.kind, setId: p.setId || '' }; life.statusCalls = 0
      return { runId: life.run.runId }
    }),
    'system.lifecycle.status': byRun((p) => {
      if (!life.run || p.runId !== life.run.runId) return { error: 'NOT_FOUND' }
      life.statusCalls += 1
      const done = life.statusCalls > 1
      if (life.run.kind === 'BACKUP') { if (done) life.backedUp = true
        return { runId: life.run.runId, kind: 'BACKUP', setId: done ? '20261204T1530' : '', status: done ? 'DONE' : 'RUNNING', phase: done ? 'DONE' : 'BACKUP',
          counts: done ? { setId: '20261204T1530', rows: 1790, files: 20, bytes: 2300000 } : {}, backupUri: done ? 'drive:20261204T1530' : '', startedAt: at(0), finishedAt: done ? at(1) : '', demoAccounts: [] } }
      if (life.run.kind === 'RESTORE') return { runId: life.run.runId, kind: 'RESTORE', setId: life.run.setId, status: done ? 'DONE' : 'RUNNING', phase: done ? 'DONE' : 'WRITE',
        counts: done ? { put: 130, deleted: 2 } : {}, backupUri: 'drive:20261204T1207', startedAt: at(0), finishedAt: done ? at(2) : '', demoAccounts: [] }
      if (done) life.mode = life.run.kind
      return { runId: life.run.runId, kind: life.run.kind, status: done ? 'DONE' : 'RUNNING', phase: done ? 'DONE' : 'DELETE', counts: done ? { deleted: 18, seeded: { vehicles: 20 } } : {},
        backupUri: '', startedAt: at(0), finishedAt: done ? at(2) : '',
        demoAccounts: done && life.run.kind === 'DEMO' ? [{ username: 'demo_admin', role: 'ผู้ดูแลระบบ' }, { username: 'demo_approver', role: 'ผู้อนุมัติลงทะเบียน' }] : [] }
    }),
    // VC-ADR-078 PR 3: two nightly sets (one incomplete); vc_vehicles has one row deleted since the backup
    // VC-ADR-082: back up now (confirm:true) → a BACKUP run; when it is done the list has the new T set
    'system.backup.now': admin((p) => { if (p.confirm !== true) return { error: 'BACKUP_NOW_NOT_CONFIRMED' }
      life.run = { runId: 'run-e2e-backup', kind: 'BACKUP' }; life.statusCalls = 0; return { runId: life.run.runId } }),
    'system.backup.list': admin(() => ({ sets: [...(life.backedUp ? [{ date: '20261204T1530', pre: true, complete: true, files: 20, bytes: 2300000 }] : []),
      { date: '20261204', complete: false, files: 3, bytes: 4096 }, { date: '20261203', complete: true, files: 17, bytes: 2255650 }],
      tables: ['vc_users', 'vc_vehicles'], keep: 14, restorable: ['vc_users', 'vc_vehicles'] })),
    'system.backup.compare': admin((p) => { const gone = p.table === 'vc_vehicles' && !life.restored; return p.date !== '20261203' ? { error: 'BACKUP_SET_INCOMPLETE' }
      : { date: p.date, table: p.table, verified: true, problems: [], backupRows: p.table === 'vc_vehicles' ? 121 : 9, manifestRows: p.table === 'vc_vehicles' ? 121 : 9,
        currentRows: gone ? 120 : p.table === 'vc_vehicles' ? 121 : 9, same: gone ? 120 : p.table === 'vc_vehicles' ? 121 : 9, changed: 0, missingNow: gone ? 1 : 0, newSince: 0,
        samples: { changed: [], missingNow: gone ? ['v0003'] : [], newSince: [] }, backupStartedAt: '2026-12-03T05:08:24.373Z', backendVersion: '0.9.112' } }),
    // VC-ADR-078 PR 4: v0003 comes back with its contact, QR and photo rows; the password is "owner-pass"
    'system.backup.restorePreview': admin((p) => ({ planDigest: 'p'.repeat(64), writes: life.restored ? 0 : 4, conflicts: 0,
      rows: [['vc_vehicles', p.ids[0]], ['vc_vehicle_contacts', 'c0003'], ['vc_qr_tokens', 'q0003'], ['vc_vehicle_photos', 'p0003']]
        .map(([table, id]) => ({ table, id, action: life.restored ? 'SAME' : 'CREATE', conflict: false })) })),
    'system.backup.restoreRows': admin((p) => { if (p.password !== 'owner-pass') return { error: 'INVALID_CREDENTIALS' }
      life.restored = true; return { date: p.date, table: p.table, restored: 4, created: 4, replaced: 0, auditId: 'a1b2c3d4e5f60718' } }),
    'system.reset.preview': (p) => ({ phrase: 'RESET P6VC', planDigest: 'd'.repeat(64), options: { keepUsers: p.keepUsers !== false, keepCampaigns: p.keepCampaigns === true },
      deleteByTable: { vc_vehicles: vehicles.length, vc_vehicle_photos: vehicles.length * 5, ...(p.keepCampaigns ? {} : { vc_campaigns: campaigns.length }), ...(p.keepUsers === false ? { vc_users: users.length - 1 } : {}) },
      deleteTotal: vehicles.length * 6 + (p.keepCampaigns ? 0 : campaigns.length) + (p.keepUsers === false ? users.length - 1 : 0),
      keptByTable: { vc_reference_values: 645, vc_settings: 3, ...(p.keepUsers === false ? { vc_users: 1 } : { vc_users: users.length }) }, driveFiles: vehicles.length * 5 }),
    'system.reset.execute': (p) => {
      if (p.confirmation !== 'RESET P6VC') return { error: 'RESET_CONFIRMATION_INVALID' }
      if (p.password !== 'e2e-password-123') return { error: 'INVALID_CREDENTIALS' }
      const n = vehicles.length; vehicles.splice(0)
      return { deleted: n * 6, deleteByTable: { vc_vehicles: n }, drive: { status: 'DONE', trashed: n * 5, more: false } }
    },
    'vehicles.list': (p) => {
      if (p.printState && !['NOT_PRINTED', 'PRINTED'].includes(p.printState)) return { error: 'INVALID_REQUEST' }
      const rows = vehicles.map(({ qr, ...v }) => ({ stickerCategory: '', ...v, ...printInfo[v.vehicleId], organizationName: orgName(printInfo[v.vehicleId]?.organizationId), sticker: sticker(v) }))
        .filter((v) => (!p.organizationId || v.organizationId === p.organizationId) && (!p.stickerCategory || v.stickerCategory === p.stickerCategory)
          && (!p.printState || v.qrPrintState === p.printState) && (!p.plate || v.plate === String(p.plate).replace(/[\s-]/g, '')))
      const out = page(rows, p)
      return p.withFilterOptions ? { ...out, filterOptions: { organizations: orgs.filter((o) => o.status === 'ACTIVE').map((o) => ({ id: o.organization_id, name: o.name })),
        stickerCategories: withInk(stickerConfig), printStates: ['NOT_PRINTED', 'PRINTED'] } } : out
    },
    'qr.markPrinted': (p) => {
      const marked = p.vehicleIds.filter((id) => qrCode[id]), skipped = p.vehicleIds.filter((id) => !qrCode[id])
      for (const id of marked) printInfo[id] = { ...printInfo[id], qrPrintState: 'PRINTED', qrPrintedAt: at(0) }
      return { marked: marked.length, skipped, printedAt: at(0) }
    },
    'vehicles.detail': (p) => { const v = vehicles.find((x) => x.vehicleId === p.vehicleId); return v ? detail(v, true) : { error: 'NOT_FOUND' } },
    'qr.history': (p) => ({ items: [
      { qrId: 'q2', status: 'ACTIVE', issuedAt: at(-60), issuedByName: 'ผู้ดูแลระบบทดสอบ', reason: 'DAMAGED', note: 'สติกเกอร์ซีดจนอ่านไม่ได้', replacesQrId: 'q1', revokedAt: '', revokedByName: '', revokeReason: '', revokeNote: '' },
      { qrId: 'q1', status: 'REVOKED', issuedAt: at(-120), issuedByName: 'ผู้ดูแลระบบทดสอบ', reason: 'REGISTRATION_APPROVED', note: '', replacesQrId: '', revokedAt: at(-60), revokedByName: 'ผู้ดูแลระบบทดสอบ', revokeReason: 'DAMAGED', revokeNote: '' },
    ].map((x) => ({ ...x, vehicleId: p.vehicleId })) }),
    'qr.export': (p) => {
      const items = p.vehicleIds.map((id) => {
        const v = vehicles.find((x) => x.vehicleId === id)
        if (!v) return { vehicleId: id, status: 'NOT_FOUND' }
        const base = { vehicleId: v.vehicleId, plate: v.plate, province: v.province, vehicleType: v.vehicleType, brand: v.brand, model: v.model, color: v.color, stickerCategory: v.stickerCategory || '', sticker: sticker(v) }
        return v.qr === 'READY' ? { ...base, status: 'READY', qrId: 'a1b2c3d4e5f60718', issuedAt: v.createdAt, token: qrCode[v.vehicleId] } : { ...base, status: v.qr }
      })
      return { items, exportedAt: at(0), ready: items.filter((x) => x.status === 'READY').length, stickerPrint }
    },
    'qr.resolve': (p) => {
      if (p.token === revokedCode) return { error: 'QR_REVOKED' }
      const id = Object.keys(qrCode).find((k) => qrCode[k] === p.token); const v = vehicles.find((x) => x.vehicleId === id)
      return v ? detail(v, false) : null
    },
    'vehicles.photo': (p) => ({ photoId: p.photoId, slot: 'FRONT', mimeType: 'image/png', base64Image: PNG }),
    'audit.query': (p) => page(Array.from({ length: 23 }, (_, i) => ({ type: i % 2 ? 'LOOKUP' : 'CHANGE', eventId: CODE(i + 1), actorId: CODE(90), vehicleId: CODE(91), entityId: CODE(92), action: i % 2 ? 'DETAIL' : 'REGISTRATION_APPROVED', at: at(-i), ip: i === 22 ? '' : '203.0.113.' + (1 + i) })), p),
    // MASTER_PLAN phase 1.2: search by receipt (exact; the mock's receipts are P6-7K3Q-9A, -9B, … in order) or part of a plate
    'registrations.listPending': (p) => {
      if (p.receiptCode && p.plate) return { error: 'INVALID_REQUEST' }
      const norm = (v) => String(v).replace(/[\s-]/g, '').toUpperCase()
      const rows = publicRequests.map((x, i) => ({ x, receipt: 'P6-7K3Q-9' + 'ABCDEFGH'[i] }))
        .filter(({ x, receipt }) => (!p.receiptCode || receipt === p.receiptCode) && (!p.plate || norm(x.plate).includes(norm(p.plate))))
      return { ...page(rows.map(({ x }) => ({ requestId: x.requestId, vehicleId: x.vehicleId, submittedAt: at(0), status: 'PENDING_APPROVAL',
        plate: x.plate, provinceCode: x.province, source: 'PUBLIC', possibleDuplicate: x.plate === 'กข1234' })), p), ...(p.receiptCode || p.plate ? { truncated: false } : {}) }
    },
    // owner 2026-12-03 (FS-E2E-01): the detail of a pending request, opened full screen over the queue
    'registrations.detail': (p) => { const x = publicRequests.find((r) => r.requestId === p.requestId); return x ? { requestId: x.requestId, status: 'PENDING_APPROVAL', submittedAt: at(0),
      application: { plate_normalized: x.plate, province_code: x.province, vehicle_type: 'CAR', make: 'Toyota', model: 'Vios', color: 'ขาว', contactName: 'ผู้ทดสอบ', contactPhone: '0800000000', photos: [] } } : { error: 'NOT_FOUND' } },
    // VC-ADR-071: the registration intake with or without a session (the public path needs the switch on)
    'campaigns.validate': (p, b) => {
      if (p.campaignToken !== PUBLIC_CAMPAIGN) return { error: 'CAMPAIGN_INVALID' }
      if (b.sessionToken) return { valid: true, campaignId: 'camp-pub', publicIntake: true, stickerCategories: [{ code: 'NCO', label: 'ส.ต.ต. – ด.ต.' }], photoPolicy }
      if (!publicRegistration.enabled) return { error: 'CAMPAIGN_INVALID' }
      return { valid: true, campaignId: 'camp-pub', publicIntake: true, campaignName: 'ลงทะเบียนรถ สภ.เมือง', endsAt: at(30), noticeText: publicRegistration.noticeText,
        stickerCategories: [{ code: 'NCO', label: 'ส.ต.ต. – ด.ต.' }], photoPolicy, references: PUBLIC_REFERENCES }
    },
    'photos.upload': (p, b) => (!b.sessionToken && !publicRegistration.enabled ? { error: 'CAMPAIGN_INVALID' } : { photoId: 'ph-' + p.slot + '-' + (uploads += 1), slot: p.slot }),
    'registrations.status': (p) => {
      const n = publicRequests.findIndex((_, i) => 'P6-7K3Q-9' + 'ABCDEFGH'[i] === p.receiptCode)
      if (n < 0 || p.phoneLast4 !== '5678') return { error: 'RECEIPT_NOT_FOUND' }
      return { receiptCode: p.receiptCode, status: publicRequests[n].status || 'PENDING', submittedAt: at(0).slice(0, 10), reviewedAt: publicRequests[n].status ? at(0).slice(0, 10) : '' }
    },
    'registrations.submit': (p, b) => {
      if (!b.sessionToken && !publicRegistration.enabled) return { error: 'CAMPAIGN_INVALID' }
      const x = { requestId: 'req-pub-' + (publicRequests.length + 1), vehicleId: 'veh-pub-' + (publicRequests.length + 1), plate: p.plate, province: p.province }
      publicRequests.push(x)
      return { requestId: x.requestId, vehicleId: x.vehicleId, status: 'PENDING_APPROVAL', receiptCode: 'P6-7K3Q-9' + 'ABCDEFGH'[publicRequests.length - 1] }
    },
    'changes.listPending': (p) => page([], p),
    'retention.listDue': (p) => page([], p),
  }

  const state = { sessionExpired: false }
  async function handle(route) {
    const body = JSON.parse(route.request().postData() || '{}')
    const op = `${body.group}.${body.action}`
    calls.push({ op, payload: body.payload || {}, hasSession: Boolean(body.sessionToken) })
    const fn = handlers[op]
    // F12: from here on the server refuses every session (idle expiry)
    const out = state.sessionExpired && body.sessionToken ? { error: 'SESSION_IDLE_EXPIRED' } : fn ? fn(body.payload || {}, body) : { error: 'E2E_UNMOCKED' }
    const ok = !(out && typeof out === 'object' && 'error' in out && Object.keys(out).length === 1) // null = ok with no data
    const envelope = ok ? { ok: true, data: out, error: null, requestId: body.requestId || 'e2e' }
      : { ok: false, data: null, error: { code: out.error, message: 'e2e' }, requestId: body.requestId || 'e2e' }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(envelope) })
  }
  return { handle, calls, state, setPublic: (v) => { publicRegistration = { ...publicRegistration, ...v } },
    addPending: (x) => { publicRequests.push({ requestId: 'req-pub-' + (publicRequests.length + 1), vehicleId: 'veh-pub-' + (publicRequests.length + 1), ...x }) }, data: { users, orgs, campaigns, vehicles, qrCode, revokedCode, lifecycle, life } }
}
