// One rule for Thai phone numbers (owner 2026-12-04: "ตอนเก็บควรเก็บเป็นรูปแบบนี้ 0991546895 แต่ตอนแสดงอาจแสดงในรูปแบบ
// เช่น 09-9154-6895 เพราะมีผลกับการค้นหา") — the core and the web app import this file, so a number typed any way is
// stored, compared and searched in ONE form and shown in one form.
//   thaiPhone(any)   '099-154-6895' / '099 154 6895' / '+66 99 154 6895' / '66991546895' / '0991546895' → '0991546895'
//                    (mobile 10 digits 06/08/09, landline 9 digits 02-07); anything else → '' (not a Thai number)
//   phoneText(any)   → '09-9154-6895' (mobile) / '02-123-4567' (landline); not a Thai number → shown as given
//   phoneE164(any)   → '+66991546895' (the old stored form, kept while rows move to `phone`); '' when not a Thai number
//   phoneHref(any)   → 'tel:0991546895' for a tap-to-call link; '' when not a Thai number
export function thaiPhone(value) {
  const raw = String(value == null ? '' : value).trim();
  if (!raw || /[^\d\s+().-]/.test(raw)) return '';
  let digits = raw.replace(/\D/g, '');
  if (raw.startsWith('+') || (digits.startsWith('66') && digits.length >= 10)) {
    if (!digits.startsWith('66')) return '';
    digits = '0' + digits.slice(2);
  }
  if (/^0[689]\d{8}$/.test(digits)) return digits; // mobile
  if (/^0[2-7]\d{7}$/.test(digits)) return digits; // landline
  return '';
}

export function phoneText(value) {
  const p = thaiPhone(value);
  if (!p) return String(value == null ? '' : value).trim();
  return p.length === 10 ? `${p.slice(0, 2)}-${p.slice(2, 6)}-${p.slice(6)}` : `${p.slice(0, 2)}-${p.slice(2, 5)}-${p.slice(5)}`;
}

export function phoneE164(value) {
  const p = thaiPhone(value);
  return p ? '+66' + p.slice(1) : '';
}

export function phoneHref(value) {
  const p = thaiPhone(value);
  return p ? 'tel:' + p : '';
}

// a write path's check: any typed form → the stored form, or INVALID_PHONE
export function needThaiPhone(value) {
  const p = thaiPhone(value);
  if (!p) throw new Error('INVALID_PHONE');
  return p;
}
