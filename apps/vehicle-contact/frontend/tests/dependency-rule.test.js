// The web app's Dependency Rule (same idea as backend/core/tests/dependency-rule.test.mjs): source dependencies point
// inwards. UI code (pages, views, features, components, layouts) reaches the outside world only through ports in
// application/, which the composition root (App.vue, main.js, router, stores/session.js) wires to infrastructure/.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const src = path.resolve(import.meta.dirname, '../src')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const files = walk(src).filter((f) => /\.(js|vue)$/.test(f))
const rel = (f) => path.relative(src, f).split(path.sep).join('/')
const layerOf = (f) => {
  const r = rel(f)
  if (COMPOSITION_ROOT.includes(r)) return 'root'
  return r.includes('/') ? r.split('/')[0] : 'root'
}
// files allowed to build the object graph (they may import anything)
const COMPOSITION_ROOT = ['App.vue', 'main.js', 'router/index.js', 'stores/session.js', 'app/pinia.js']
const UI = ['pages', 'views', 'features', 'components', 'layouts', 'stores', 'router']
const ALLOWED = {
  domain: ['domain'],
  application: ['domain', 'application'],
  infrastructure: ['domain', 'application', 'infrastructure'],
  ...Object.fromEntries(UI.map((layer) => [layer, ['domain', 'application', ...UI]])),
}
const imports = (f) => [...fs.readFileSync(f, 'utf8').matchAll(/(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] || m[2])
const target = (f, spec) => {
  if (!spec.startsWith('.')) return 'package'
  const abs = path.resolve(path.dirname(f), spec)
  if (!abs.startsWith(src + path.sep)) return 'outside-src'
  // a composition-root file is still in its folder's layer as a target (UI may use the session store)
  return rel(abs).includes('/') ? rel(abs).split('/')[0] : 'root'
}

describe('FE-DEP dependency rule', () => {
  it('FE-DEP-01 every import follows the rule (UI never imports infrastructure)', () => {
    const wrong = []
    for (const f of files) {
      const layer = layerOf(f)
      if (layer === 'root') continue
      expect(ALLOWED[layer], 'unknown layer folder: ' + layer).toBeTruthy()
      for (const spec of imports(f)) {
        const t = target(f, spec)
        if (t === 'package' || t === 'outside-src') continue
        if (!ALLOWED[layer].includes(t)) wrong.push(`${rel(f)} → ${spec} (${layer} may not use ${t})`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('FE-DEP-02 the rule bites (a UI file importing infrastructure is caught)', () => {
    const fake = path.join(src, 'pages', 'X.vue')
    expect(target(fake, '../infrastructure/media/qr-image.js')).toBe('infrastructure')
    expect(ALLOWED.pages.includes('infrastructure')).toBe(false)
  })
})
