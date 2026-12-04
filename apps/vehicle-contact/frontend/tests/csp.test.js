// CSP of the built web app (csp.config.js). The E2E suite runs every page under it and fails on any blocked load;
// these checks pin the rules that keep it a real wall.
import { describe, expect, it } from 'vitest'
import { buildCsp, cspPlugin } from '../csp.config.js'

const CORE = 'https://p6vc-core-46858005337.asia-southeast3.run.app/api/frontend'
const parse = (csp) => Object.fromEntries(csp.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v] }))

describe('CSP-01..03 content security policy', () => {
  it('CSP-01 scripts only from this site: no inline script, no eval, no other host; no plugins, no <base> tricks', () => {
    const p = parse(buildCsp(CORE))
    expect(p['script-src']).toEqual(["'self'"])
    expect(p['object-src']).toEqual(["'none'"])
    expect(p['base-uri']).toEqual(["'self'"])
    expect(p['form-action']).toEqual(["'self'"])
    expect(buildCsp(CORE)).not.toMatch(/unsafe-eval|\*/)
  })
  it('CSP-02 API calls go to the core origin only (the path is dropped); a bad or missing URL adds nothing', () => {
    expect(parse(buildCsp(CORE))['connect-src']).toContain('https://p6vc-core-46858005337.asia-southeast3.run.app')
    expect(parse(buildCsp('not a url'))['connect-src']).not.toContain('not')
    expect(parse(buildCsp(''))['connect-src'][0]).toBe("'self'")
  })
  it('CSP-03 the plugin writes the meta right after <meta charset> of the built page only', () => {
    const plugin = cspPlugin(CORE)
    expect(plugin.apply).toBe('build')
    const html = plugin.transformIndexHtml.handler('<html><head>\n    <meta charset="UTF-8" />\n    <title>x</title></head></html>')
    expect(html).toMatch(/<meta charset="UTF-8" \/>\n {4}<meta http-equiv="Content-Security-Policy" content="default-src 'self'; /)
  })
})
