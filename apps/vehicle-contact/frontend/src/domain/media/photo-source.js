// The first check on a picked file, before any decoding (pure rule: type and size only).
export const MAX_SOURCE_BYTES = 25_000_000

export function sourceImageProblem(file) {
  if (!file) return 'ยังไม่ได้เลือกภาพ'
  if (!/^image\//.test(file.type || '')) return 'ไฟล์นี้ไม่ใช่รูปภาพ'
  if (file.size < 1 || file.size > MAX_SOURCE_BYTES) return 'ไฟล์ใหญ่เกิน 25 MB'
  return ''
}
