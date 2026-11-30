// VC-ADR-068 B2 (owner 2026-11-30: "ส่งรหัสไปที่ email ของ system admin … คนที่ลบได้ควรมีคนเดียว" → the Gmail of the
// Apps Script owner): by default the bridge sends mail to the account the script RUNS AS (executeAs USER_DEPLOYING = the
// owner). Owner 2026-11-30 "อยากให้สามารถเปลี่ยน อีเมลของ user systemadmin ได้ในอนาคต" → approved design: the core may pass
// ONE address `to` — the data owner's verified address, changed only with password + a code to the old AND the new address
// (B3). The bridge only checks its shape; no address is ever in code or env (the repository is public).
// Plain text only, no links (anti-phishing), short. Errors are fixed codes. Shared by the GAS bridge and its tests.
export const OWNER_MAIL_SUBJECT_MAX = 120;
export const OWNER_MAIL_BODY_MAX = 2000;
const LINK = /(https?:\/\/|www\.)/i;
const EMAIL = /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[a-z]{2,}$/i; // one plain address, no lists or display names

// t***@gmail.com — enough for the screen to say where the code went
export function maskEmail(address) {
  const s = String(address || ''), at = s.indexOf('@');
  if (at < 1) return '';
  return s[0] + '***' + s.slice(at);
}

export function createOwnerMail({mailApp, session}) {
  const owner = () => {
    const address = String(session && session.getEffectiveUser && session.getEffectiveUser().getEmail() || '');
    if (!address.includes('@')) throw new Error('MAIL_OWNER_UNKNOWN');
    return address;
  };
  return Object.freeze({
    // {subject, body} → {sent: true, to: masked}
    send(args) {
      const subject = String(args && args.subject || ''), body = String(args && args.body || '');
      const asked = args && args.to !== undefined && args.to !== '' ? String(args.to).trim().toLowerCase() : '';
      if (asked && (asked.length > 254 || !EMAIL.test(asked))) throw new Error('INVALID_MAIL');
      if (!subject || subject.length > OWNER_MAIL_SUBJECT_MAX || !body || body.length > OWNER_MAIL_BODY_MAX) throw new Error('INVALID_MAIL');
      if (LINK.test(subject) || LINK.test(body)) throw new Error('INVALID_MAIL');
      if (!mailApp) throw new Error('MAIL_UNAVAILABLE');
      const to = asked || owner();
      if (mailApp.getRemainingDailyQuota() < 1) throw new Error('MAIL_QUOTA_EXCEEDED');
      mailApp.sendEmail(to, subject, body);
      return {sent: true, to: maskEmail(to)};
    },
    // {} → {quota, to: masked} — the probe that the mail scope is authorized
    status() {
      if (!mailApp) throw new Error('MAIL_UNAVAILABLE');
      return {quota: mailApp.getRemainingDailyQuota(), to: maskEmail(owner())};
    }
  });
}
