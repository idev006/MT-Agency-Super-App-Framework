// MASTER_PLAN 2026-12-02 phase 1.2 (SOP-PUB-01/02): ONE search box on the review queue — a receipt number is recognised
// (P6-XXXX-XX, any case, hyphens or spaces optional; alphabet without 0 O 1 I L), anything else is part of a plate.
const RECEIPT_LOOSE = /^P6[-\s]?([A-HJ-NP-Z2-9]{4})[-\s]?([A-HJ-NP-Z2-9]{2})$/

export function parseQueueSearch(text) {
  const value = String(text ?? '').normalize('NFKC').trim()
  if (!value) return {}
  const receipt = value.toUpperCase().replace(/\s+/g, ' ').match(RECEIPT_LOOSE)
  if (receipt) return { receiptCode: `P6-${receipt[1]}-${receipt[2]}` }
  return { plate: value.slice(0, 24) }
}

export const isSearching = (query) => Boolean(query && (query.receiptCode || query.plate))
