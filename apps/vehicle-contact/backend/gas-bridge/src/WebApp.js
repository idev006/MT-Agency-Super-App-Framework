// Candidate GAS web app for N4: only the signed Google Drive photo bridge remains.
// It is built and tested separately from the currently published GAS API/editor bundle.
import packageInfo from '../../gas/package.json' with {type: 'json'};
import {createOwnerMail} from '../../core/src/lib/infrastructure/media/OwnerMail.js';
import {createMediaBridgeServer, isMediaBridgeRequest}
  from '../../core/src/lib/infrastructure/media/MediaBridgeServer.js';

const output = value => ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
const error = code => ({ok: false, requestId: null, data: null, error: {code, message: 'Request could not be completed'}});

export function doGet() {
  return output({ok: true, requestId: null, data: {service: 'p6vc-media-bridge', status: 'ready',
    bridgeVersion: packageInfo.version, releaseChannel: 'development'}, error: null});
}

// VC-ADR-068 B2: the owner runs this ONCE in the Apps Script editor (Run ▸ authorizeOwnerMail): Google asks to allow
// "send email as you"; it then sends one test mail to the owner. Only after that may the new version be pinned —
// pinning first would break the whole bridge (photo upload / read) until the scope is granted (brief v6 F1).
export function authorizeOwnerMail() {
  const result = createOwnerMail({mailApp: MailApp, session: Session}).send({subject: 'P6VC: ทดสอบการส่งรหัสยืนยัน',
    body: 'อีเมลทดสอบจากระบบ P6 Vehicle Contact\nใช้ยืนยันว่าระบบส่งรหัสยืนยันถึงบัญชีนี้ได้ ไม่ต้องทำอะไรต่อ\nถ้าคุณไม่ได้สั่งให้ส่ง ให้แจ้งผู้ดูแลระบบ'});
  Logger.log('AUTHORIZE_OWNER_MAIL ' + JSON.stringify(result));
  return result;
}

// mail is optional for the photo ops: a runtime without MailApp / Session still serves Drive
const mailServices = () => ({mailApp: typeof MailApp === 'undefined' ? null : MailApp, session: typeof Session === 'undefined' ? null : Session});

export function doPost(e) {
  const contents = e?.postData?.contents;
  if (typeof contents !== 'string' || contents.length > 8 * 1024 * 1024) return output(error('BAD_REQUEST'));
  try {
    const request = JSON.parse(contents);
    if (!isMediaBridgeRequest(request)) return output(error('NOT_FOUND'));
    return output(createMediaBridgeServer({propertiesService: PropertiesService, utilities: Utilities,
      driveApp: DriveApp, ...mailServices()}).handle(request));
  } catch { return output(error('BAD_REQUEST')); }
}
