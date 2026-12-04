// VC-ADR-087 PR 2 (BRIEF_SMART_VEHICLE_SEARCH_20261204): the web app's one search box
import { describe, expect, it, vi } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ref } from 'vue'
import { understandQuery } from '../src/domain/vehicles/search-query.js'
import { createCoreVehicleSearchRepository, VehicleSearchContractError } from '../src/infrastructure/vehicles/core-vehicle-search-repository.js'
import { useVehicleSearch } from '../src/features/vehicle-search/useVehicleSearch.js'

const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8')
const vehicle = { vehicleId: 'v1', plate: '1กท1234', province: '10', status: 'ACTIVE', contacts: [] }
const list = { candidates: [
  { vehicleId: 'v1', plate: 'กท1234', province: '10', brand: 'Toyota', model: 'Vios', color: 'WHITE', colorLabel: 'ขาว', vehicleType: 'CAR', vehicleTypeLabel: 'รถยนต์', contacts: [{ name: 'must-not-pass' }] },
  { vehicleId: 'v2', plate: 'กท5678', province: '30' },
], total: 2, truncated: false, understood: { series: '', letters: 'กท', number: '', province: '' } }

describe('SW-01 the box understands what the officer remembers (the core parser, the web province list)', () => {
  it.each([
    ['กท', { query: 'กท' }, 'หมวด กท · ทุกจังหวัด'],
    ['1234', { query: '1234' }, 'เลข 1234 · ทุกจังหวัด'],
    ['กท  ๑๒๓๔', { query: 'กท 1234' }, 'หมวด กท · เลข 1234 · ทุกจังหวัด'],
    ['กท-1234', { query: 'กท 1234' }, 'หมวด กท · เลข 1234 · ทุกจังหวัด'],
    ['1กท 1234', { query: '1กท 1234' }, 'หมวด 1กท · เลข 1234 · ทุกจังหวัด'],
    ['1234 โคราช', { query: '1234 นครราชสีมา' }, 'เลข 1234 · นครราชสีมา'],
    ['กท 1234 กรุงเทพ', { plate: 'กท1234', province: '10', query: 'กท 1234 กรุงเทพมหานคร' }, 'หมวด กท · เลข 1234 · กรุงเทพมหานคร'],
    ['1กท1234 กทม', { plate: '1กท1234', province: '10', query: '1กท 1234 กรุงเทพมหานคร' }, 'หมวด 1กท · เลข 1234 · กรุงเทพมหานคร'],
  ])('%s', (text, criteria, summary) => {
    const q = understandQuery(text)
    expect(q.valid).toBe(true)
    expect(q.criteria).toEqual(criteria)
    expect(q.summary).toBe(summary)
  })

  it('the optional province box filters only when the text names no province', () => {
    expect(understandQuery('กท 1234', '21').criteria).toEqual({ plate: 'กท1234', province: '21', query: 'กท 1234 ระยอง' })
    expect(understandQuery('กท', '21').criteria).toEqual({ query: 'กท ระยอง' })
    expect(understandQuery('กท 1234 โคราช', '21').criteria.province).toBe('30')
    expect(understandQuery('กท', 'XX').criteria).toEqual({ query: 'กท' })
  })

  it('too little, an unknown or an unclear province → a Thai reason, nothing to send', () => {
    for (const text of ['', '  ', '12', 'กรุงเทพ']) expect(understandQuery(text)).toMatchObject({ valid: false, reason: 'SEARCH_TOO_SHORT', criteria: null })
    expect(understandQuery('กท 1234 ปารีส')).toMatchObject({ valid: false, reason: 'PROVINCE_NOT_RECOGNIZED' })
    const unclear = understandQuery('กท 1234 สุ')
    expect(unclear).toMatchObject({ valid: false, reason: 'PROVINCE_AMBIGUOUS', plateText: 'กท 1234' })
    expect(unclear.choices.length).toBeGreaterThan(1)
    expect(unclear.choices.every((c) => c.label.startsWith('สุ'))).toBe(true)
    expect(understandQuery('ก'.repeat(81))).toMatchObject({ valid: false, reason: 'INVALID_QUERY' })
  })
})

describe('SW-02 one parser: the web imports the core module, no copy', () => {
  it('search-query.js imports PlateQuery.js from the core and no web file defines its own parser', () => {
    expect(read('domain/vehicles/search-query.js')).toContain("from '../../../../backend/core/src/lib/domain/policies/PlateQuery.js'")
    const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))
    const own = walk(new URL('../src', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
      .filter((f) => /\.(js|vue)$/.test(f) && /function (parsePlateQuery|resolveProvince|normalizeSearchText)\b/.test(readFileSync(f, 'utf8')))
    expect(own).toEqual([])
  })
})

describe('SW-03 repository: partial search, list without contacts, exact lookup first', () => {
  it('{query} → one partial call; several matches → candidates without contacts', async () => {
    const callOperation = vi.fn().mockResolvedValue({ data: list, requestId: 'r1' })
    const result = await createCoreVehicleSearchRepository({ callOperation }).lookup({ query: ' กท ' }, { permissions: ['vehicle.lookup', 'vehicle.contact.read'] })
    expect(callOperation).toHaveBeenCalledTimes(1)
    expect(callOperation).toHaveBeenCalledWith('vehicles.lookup', { query: 'กท' }, { signal: undefined })
    expect(result).toMatchObject({ vehicle: null, history: [], total: 2, truncated: false, requestIds: { lookup: 'r1' } })
    expect(result.candidates.map((c) => c.vehicleId)).toEqual(['v1', 'v2'])
    expect(result.candidates[0]).toMatchObject({ plate: 'กท1234', province: '10', brand: 'Toyota', colorLabel: 'ขาว', vehicleTypeLabel: 'รถยนต์' })
    expect(JSON.stringify(result)).not.toContain('must-not-pass')
  })

  it('plate + province + query: the exact lookup first; the partial search only when it finds nothing', async () => {
    const found = vi.fn().mockResolvedValue({ data: vehicle, requestId: 'r1' })
    await createCoreVehicleSearchRepository({ callOperation: found }).lookup({ plate: 'กท1234', province: '10', query: 'กท 1234 กรุงเทพมหานคร' })
    expect(found).toHaveBeenCalledTimes(1)
    expect(found).toHaveBeenCalledWith('vehicles.lookup', { plate: 'กท1234', province: '10' }, { signal: undefined })

    const fallback = vi.fn().mockResolvedValueOnce({ data: null, requestId: 'r1' }).mockResolvedValueOnce({ data: vehicle, requestId: 'r2' })
    const result = await createCoreVehicleSearchRepository({ callOperation: fallback }).lookup({ plate: 'กท1234', province: '10', query: 'กท 1234 กรุงเทพมหานคร' })
    expect(fallback).toHaveBeenNthCalledWith(2, 'vehicles.lookup', { query: 'กท 1234 กรุงเทพมหานคร' }, { signal: undefined })
    expect(result.vehicle.plate).toBe('1กท1234')
  })

  it('no match → the same empty answer as before; a broken list fails closed', async () => {
    const none = vi.fn().mockResolvedValue({ data: { candidates: [], total: 0, truncated: false }, requestId: 'r1' })
    expect(await createCoreVehicleSearchRepository({ callOperation: none }).lookup({ query: '9999' }))
      .toMatchObject({ vehicle: null, candidates: [], total: 0 })
    const broken = vi.fn().mockResolvedValue({ data: { candidates: [{ plate: 'x' }], total: 1 }, requestId: 'r1' })
    await expect(createCoreVehicleSearchRepository({ callOperation: broken }).lookup({ query: 'กท' })).rejects.toEqual(expect.any(VehicleSearchContractError))
    const noTotal = vi.fn().mockResolvedValue({ data: { candidates: [] }, requestId: 'r1' })
    await expect(createCoreVehicleSearchRepository({ callOperation: noTotal }).lookup({ query: 'กท' })).rejects.toEqual(expect.any(VehicleSearchContractError))
  })
})

describe('SW-04 the page state: several matches → a list; choosing one → the plate lookup', () => {
  it('candidates phase, then choose runs {plate, province}', async () => {
    const lookup = vi.fn().mockResolvedValueOnce({ vehicle: null, history: [], ...list, requestIds: {} })
      .mockResolvedValueOnce({ vehicle, history: [], requestIds: {} })
    const permissions = ref(['vehicle.lookup'])
    const search = useVehicleSearch({ repository: { lookup }, permissions })
    await search.search({ query: 'กท' })
    expect(lookup).toHaveBeenNthCalledWith(1, { query: 'กท' }, { permissions: ['vehicle.lookup'] })
    expect(search.phase.value).toBe('candidates')
    await search.choose({ plate: 'กท1234', province: '10' })
    expect(lookup).toHaveBeenNthCalledWith(2, { plate: 'กท1234', province: '10' }, { permissions: ['vehicle.lookup'] })
    expect(search.phase.value).toBe('success')
  })

  it('no match is still "empty"; a rate limit is an error with its own Thai text', async () => {
    const search = useVehicleSearch({ repository: { lookup: vi.fn().mockResolvedValue({ vehicle: null, history: [], candidates: [], total: 0 }) }, permissions: ['vehicle.lookup'] })
    await search.search({ query: '9999' })
    expect(search.phase.value).toBe('empty')
    expect(read('domain/vehicles/search-query.js')).toContain('RATE_LIMITED:')
    expect(read('pages/VehicleSearchPage.vue')).toContain('QUERY_ERROR_TEXT[search.failure.value?.code]')
  })
})

describe('SW-05 screens: one box, Enter searches, the list on both pages that search by plate', () => {
  const form = read('features/vehicle-search/components/VehicleSearchForm.vue')
  it('one free-text box with what was understood; the province box is optional', () => {
    expect(form).toContain('name="query"')
    expect(form).toContain('enterkeyhint="search"')
    expect(form).toContain('data-understood')
    expect(form).not.toMatch(/<SearchableReferenceCombobox[^>]*required/)
    expect(form).toContain('@submit.prevent="submit"')
    expect(form).not.toContain('name="plate"')
  })
  it('the search page and the QR page show the list and open the chosen vehicle', () => {
    expect(read('pages/VehicleSearchPage.vue')).toContain('@choose="search.choose"')
    expect(read('pages/QrGovernancePage.vue')).toContain('@choose="searchPlate"')
    const listView = read('features/vehicle-search/components/VehicleCandidateList.vue')
    expect(listView).not.toMatch(/\.contacts|\.phone|telHref/)
  })
})
