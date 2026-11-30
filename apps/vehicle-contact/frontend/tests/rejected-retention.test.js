// VC-ADR-065: the days a rejected request is kept — the mapper, the repository call and the card.
import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import RejectedRetentionSettings from '../src/features/settings/components/RejectedRetentionSettings.vue'
import { toRejectedDays, validRejectedDays } from '../src/domain/settings/rejected-retention.js'
import { createCoreSystemSettingsRepository } from '../src/infrastructure/settings/core-system-settings-repository.js'

describe('rejected requests retention', () => {
  it('maps the server value; an older backend or a bad value gives null (card hidden)', () => {
    expect(toRejectedDays(90)).toBe(90)
    expect(toRejectedDays(undefined)).toBeNull()
    expect(toRejectedDays(29)).toBeNull()
    expect(toRejectedDays('90')).toBeNull()
    expect(validRejectedDays(3650)).toBe(true)
    expect(validRejectedDays(3651)).toBe(false)
  })
  it('the repository sends only rejected_request_days and maps the answer', async () => {
    const callOperation = vi.fn().mockResolvedValue({ data: { idle_timeout_minutes: '30', retention_days: '365', rejected_request_days: 120 }, requestId: 'r' })
    const { settings } = await createCoreSystemSettingsRepository({ callOperation }).updateRejectedDays({ days: 120 })
    expect(callOperation).toHaveBeenCalledWith('system.config.update', { values: { rejected_request_days: 120 } }, { signal: undefined })
    expect(settings.rejectedRequestDays).toBe(120)
  })
  it('the card shows the range; read-only without manage', async () => {
    const render = (props) => renderToString(createSSRApp({ render: () => h(RejectedRetentionSettings, props) }))
    const html = await render({ days: 90, canManage: true })
    expect(html).toContain('data-rejected-days')
    expect(html).toContain('30–3,650')
    expect(html).toContain('data-rejected-save')
    expect(await render({ days: 90, canManage: false })).not.toContain('data-rejected-save')
  })
})
