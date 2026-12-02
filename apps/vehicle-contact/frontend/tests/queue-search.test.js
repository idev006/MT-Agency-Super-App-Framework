import { describe, expect, it } from 'vitest'
import { isSearching, parseQueueSearch } from '../src/domain/review/queue-search.js'

describe('review queue search (MASTER_PLAN phase 1.2)', () => {
  it('QS-01 a receipt number in any common shape → the canonical receipt', () => {
    for (const typed of ['P6-9KWE-2T', 'p6-9kwe-2t', ' P6 9KWE 2T ', 'P69KWE2T', 'p6-9kwe2t'])
      expect(parseQueueSearch(typed)).toEqual({ receiptCode: 'P6-9KWE-2T' })
  })

  it('QS-02 anything else is part of a plate (Thai, digits, spaces kept for the backend to drop); look-alikes 0 O 1 I L are not a receipt', () => {
    expect(parseQueueSearch('ทด 9471')).toEqual({ plate: 'ทด 9471' })
    expect(parseQueueSearch('9471')).toEqual({ plate: '9471' })
    expect(parseQueueSearch('P6-0000-00')).toEqual({ plate: 'P6-0000-00' })
    expect(parseQueueSearch('P6-OIL1-AA')).toEqual({ plate: 'P6-OIL1-AA' })
    expect(parseQueueSearch('x'.repeat(40)).plate).toHaveLength(24)
  })

  it('QS-03 empty → no search', () => {
    for (const nothing of ['', '   ', null, undefined]) expect(parseQueueSearch(nothing)).toEqual({})
    expect(isSearching({})).toBe(false)
    expect(isSearching({ plate: '1' })).toBe(true)
    expect(isSearching({ receiptCode: 'P6-9KWE-2T' })).toBe(true)
  })
})
