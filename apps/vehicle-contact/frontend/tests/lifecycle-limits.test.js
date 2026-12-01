// VC-ADR-068 (owner 2026-12-01): the Init press limits as a data-owner setting — ranges mirror the backend, the mapper hides
// the card on an older backend, the repository sends exactly the four values, the card renders and saves only valid input.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { renderToString } from 'vue/server-renderer'
import { createSSRApp, h } from 'vue'
import { LIFECYCLE_LIMITS_KEY, LIMIT_FIELDS, LIMIT_RANGES, toLifecycleLimits, validLifecycleLimits } from '../src/domain/settings/lifecycle-limits.js'
import { createCoreSystemSettingsRepository } from '../src/infrastructure/settings/core-system-settings-repository.js'
import LifecycleLimitsSettings from '../src/features/settings/components/LifecycleLimitsSettings.vue'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const DEFAULTS = { demoPerDay: 3, demoGapMinutes: 10, productionPerDay: 1, realUseGapMinutes: 60 }

describe('lifecycle limits', () => {
  it('LIM-01 the ranges and the key mirror the backend LifecyclePolicy', () => {
    const policy = read('../../backend/core/src/lib/domain/policies/LifecyclePolicy.js')
    const ranges = policy.match(/export const LIMIT_RANGES = Object\.freeze\((\{[^)]*\})\);/)[1]
    expect(JSON.parse(ranges.replace(/(\w+):/g, '"$1":'))).toEqual(LIMIT_RANGES)
    expect(policy).toContain(`export const LIMITS_KEY = '${LIFECYCLE_LIMITS_KEY}';`)
    expect(LIMIT_FIELDS.map((f) => f.key)).toEqual(Object.keys(LIMIT_RANGES))
  })
  it('LIM-02 valid only with four whole numbers in range; anything else maps to null (card hidden)', () => {
    expect(validLifecycleLimits(DEFAULTS)).toBe(true)
    expect(validLifecycleLimits({ ...DEFAULTS, realUseGapMinutes: 9 })).toBe(false)
    expect(validLifecycleLimits({ ...DEFAULTS, demoPerDay: 2.5 })).toBe(false)
    expect(toLifecycleLimits(DEFAULTS)).toEqual(DEFAULTS)
    expect(toLifecycleLimits(undefined)).toBe(null)
    expect(toLifecycleLimits({ demoPerDay: 3 })).toBe(null)
  })
  it('LIM-03 the repository maps the setting and sends exactly the four values', async () => {
    const calls = []
    const base = { idle_timeout_minutes: 30, retention_days: 365, [LIFECYCLE_LIMITS_KEY]: DEFAULTS }
    const repo = createCoreSystemSettingsRepository({ callOperation: async (op, payload) => { calls.push({ op, payload }); return { data: base, requestId: 'r1' } } })
    expect((await repo.get()).settings.lifecycleLimits).toEqual(DEFAULTS)
    await repo.updateLifecycleLimits({ limits: { ...DEFAULTS, extra: 1 } })
    expect(calls.at(-1)).toEqual({ op: 'system.config.update', payload: { values: { [LIFECYCLE_LIMITS_KEY]: DEFAULTS } } })
  })
  it('LIM-04 the card shows the four fields with their ranges', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(LifecycleLimitsSettings, { limits: DEFAULTS }) }))
    expect(html).toContain('data-lifecycle-limits')
    for (const f of LIMIT_FIELDS) expect(html).toContain(`data-limit="${f.key}"`)
    expect(html).toContain('10–4,320')
  })
})
