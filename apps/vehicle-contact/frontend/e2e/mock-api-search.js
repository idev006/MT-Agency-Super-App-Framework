// VC-ADR-087: vehicles.lookup like the core — the old {plate, province} exact lookup, or {query} through the core's own
// parser: one ACTIVE match → its full view; several / none → {candidates (no contacts), total, truncated, understood}
import { parsePlateQuery, platePartsOf } from '../../backend/core/src/lib/domain/policies/PlateQuery.js'
import { PROVINCES } from '../src/domain/reference/provinces.js'

const LIST = PROVINCES.map(({ code, label }) => [code, label])

export function searchHandlers({ vehicles, detail }) {
  return {
    'vehicles.lookup': (p) => {
      const active = vehicles.filter((v) => v.status === 'ACTIVE')
      if (p.query === undefined && p.plate && p.province) {
        const v = active.find((x) => x.plate === String(p.plate).replace(/[\s-]/g, '') && x.province === p.province)
        return v ? detail(v, false) : null
      }
      const q = parsePlateQuery(p.query ?? [p.plate, p.province].join(' '), LIST)
      if (!q.valid) return { error: q.reason }
      const rows = active.filter((v) => {
        const parts = platePartsOf(v.plate)
        return (!q.letters || parts.plate_letters === q.letters) && (!q.series || parts.plate_series === q.series)
          && (!q.number || parts.plate_number === q.number) && (!q.province || v.province === q.province)
      })
      if (rows.length === 1) return detail(rows[0], false)
      return { candidates: rows.map(({ vehicleId, plate, province, brand, model, color, colorLabel, vehicleType, vehicleTypeLabel }) =>
        ({ vehicleId, plate, province, brand, model, color, colorLabel, vehicleType, vehicleTypeLabel })), total: rows.length, truncated: false,
      understood: { series: q.series, letters: q.letters, number: q.number, province: q.province } }
    },
  }
}
