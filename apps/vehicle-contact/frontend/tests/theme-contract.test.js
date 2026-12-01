import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { DEFAULT_THEME, P6_THEMES, themes } from '../src/stores/ui.js'

describe('DaisyUI theme contract', () => {
  it('exposes the two P6 themes first, then the complete DaisyUI 5.8 registry, without duplicates; p6 is the default', () => {
    expect(themes.slice(0, 2)).toEqual(['p6', 'p6-dark'])
    expect(themes).toHaveLength(37)
    expect(DEFAULT_THEME).toBe('p6')
    const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
    for (const name of P6_THEMES) expect(css).toContain(`name: "${name}";`)
    expect(new Set(themes).size).toBe(themes.length)
    expect(themes).toContain('light')
    expect(themes).toContain('dark')
    expect(themes).toContain('corporate')
    expect(themes).toContain('fantasy')
  })
})
