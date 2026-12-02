#!/usr/bin/env node
// Owner 2026-12-02: "ต้องทำให้ปรับปรุงเปลี่ยนแปลงได้ง่าย โค้ดแต่ละไฟล์ไม่ควรมาก" (VC-ADR-077).
// Every source file under apps/vehicle-contact stays small: lines AND characters (long lines must not hide a big file).
//   warn  > warn.lines  or > warn.chars   (printed, CI stays green)
//   fail  > fail.lines  or > fail.chars   (CI red) — unless the file is in `baseline`, which may only shrink.
// Limits + baseline: scripts/file-size-limits.json. `--write-baseline` lowers the baseline to today's sizes (never raises it).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const configPath = join(root, 'scripts', 'file-size-limits.json')
const SKIP_DIRS = new Set(['node_modules', 'dist', 'generated', 'test-results', 'e2e-results', 'playwright-report', '.git'])
const EXT = /\.(js|mjs|cjs|vue|css|ts)$/

export function listSources(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name)) out.push(...listSources(p)) }
    else if (EXT.test(name)) out.push(p)
  }
  return out
}

export function measure(text) {
  const body = text.replace(/\r\n/g, '\n').replace(/\n$/, '')
  return { lines: body === '' ? 0 : body.split('\n').length, chars: [...body].length }
}

// one file's verdict: 'ok' | 'warn' | 'fail' (+ why)
export function judge(size, { warn, fail }, base) {
  const over = (lim) => size.lines > lim.lines || size.chars > lim.chars
  if (base) {
    if (size.lines > base.lines || size.chars > base.chars) return { level: 'fail', why: `grew past its baseline ${base.lines} lines / ${base.chars} chars` }
    return over(fail) ? { level: 'warn', why: 'over the limit (baseline) — split it when you next change it' } : { level: over(warn) ? 'warn' : 'ok', why: 'under its baseline' }
  }
  if (over(fail)) return { level: 'fail', why: `over ${fail.lines} lines or ${fail.chars} chars` }
  if (over(warn)) return { level: 'warn', why: `over ${warn.lines} lines or ${warn.chars} chars` }
  return { level: 'ok', why: '' }
}

function main() {
  const config = JSON.parse(readFileSync(configPath, 'utf8'))
  const files = config.roots.flatMap((r) => listSources(join(root, r)))
  const rel = (p) => relative(root, p).split(sep).join('/')
  const exempt = new Set(Object.keys(config.exempt))
  const rows = files.filter((p) => !exempt.has(rel(p))).map((p) => {
    const size = measure(readFileSync(p, 'utf8'))
    return { file: rel(p), size, ...judge(size, config, config.baseline[rel(p)]) }
  })
  if (process.argv.includes('--write-baseline')) {
    for (const r of rows) {
      const b = config.baseline[r.file]
      if (b) config.baseline[r.file] = { lines: Math.min(b.lines, r.size.lines), chars: Math.min(b.chars, r.size.chars) }
    }
    for (const f of Object.keys(config.baseline)) if (!rows.some((r) => r.file === f)) delete config.baseline[f] // deleted or renamed
    writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n')
  }
  const show = (r) => `  ${r.file}: ${r.size.lines} lines, ${r.size.chars} chars — ${r.why}`
  const warns = rows.filter((r) => r.level === 'warn')
  const fails = rows.filter((r) => r.level === 'fail')
  if (warns.length) console.log(`FILE_SIZE warn (${warns.length}):\n${warns.map(show).join('\n')}`)
  if (fails.length) {
    console.error(`FILE_SIZE FAIL (${fails.length}) — split the file (one job per file), see scripts/file-size-limits.json:\n${fails.map(show).join('\n')}`)
    process.exit(1)
  }
  console.log(`FILE_SIZE PASS ${rows.length} files (fail over ${config.fail.lines} lines / ${config.fail.chars} chars; ${Object.keys(config.baseline).length} baselined, ${exempt.size} exempt)`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
