// FE ↔ BE request contract (FE review item 4, 2026-11-29): every callOperation('<op>', { … }) in the web app is checked
// against the core's request DTO gate (backend/core/src/lib/api/dto/OperationPayloadValidator.js — the server refuses
// unlisted fields and missing required ones). A literal payload is checked key by key; a payload built elsewhere
// (a variable, or a spread) cannot be checked statically and is listed, so the unchecked share stays visible and small.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { parse } from '@babel/parser'
import { DTO_OPERATIONS, DTO_SCHEMAS } from '../../backend/core/src/lib/api/dto/OperationPayloadValidator.js'

const src = path.resolve(import.meta.dirname, '../src')
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]))
const rel = (f) => path.relative(src, f).split(path.sep).join('/')

function callsIn(file) {
  const ast = parse(fs.readFileSync(file, 'utf8'), { sourceType: 'module', errorRecovery: true })
  const found = []
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return
    if (node.type === 'CallExpression') {
      const callee = node.callee
      const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' ? callee.property?.name : ''
      const [op, payload] = node.arguments
      if (name === 'callOperation' && op?.type === 'StringLiteral') found.push({ file: rel(file), line: node.loc.start.line, op: op.value, payload })
    }
    for (const key of Object.keys(node)) {
      const value = node[key]
      if (key === 'loc' || key === 'start' || key === 'end') continue
      if (Array.isArray(value)) value.forEach(visit)
      else if (value && typeof value === 'object') visit(value)
    }
  }
  visit(ast.program)
  return found
}

const calls = walk(src).filter((f) => f.endsWith('.js')).flatMap(callsIn)

describe('FE request payloads follow the core DTO gate', () => {
  it('OPC-01 the web app calls operations by name, and every name exists on the core', () => {
    expect(calls.length).toBeGreaterThan(40)
    expect(calls.filter((c) => !DTO_OPERATIONS.includes(c.op)).map((c) => `${c.file}:${c.line} ${c.op}`)).toEqual([])
  })

  it('OPC-02 a literal payload sends only listed fields and every required one', () => {
    const wrong = []
    for (const c of calls) {
      if (c.payload?.type !== 'ObjectExpression') continue
      const [required, optional] = DTO_SCHEMAS[c.op]
      const props = c.payload.properties
      const keys = props.filter((p) => p.type === 'ObjectProperty' && !p.computed).map((p) => p.key.name ?? p.key.value)
      for (const key of keys) if (!(key in required) && !(key in optional)) wrong.push(`${c.file}:${c.line} ${c.op} sends unlisted '${key}'`)
      if (!props.some((p) => p.type === 'SpreadElement')) {
        for (const key of Object.keys(required)) if (!keys.includes(key)) wrong.push(`${c.file}:${c.line} ${c.op} misses required '${key}'`)
      }
    }
    expect(wrong).toEqual([])
  })

  it('OPC-03 payloads that cannot be checked statically stay a small, known set', () => {
    const unchecked = calls.filter((c) => c.payload && c.payload.type !== 'ObjectExpression').map((c) => c.op).sort()
    // each of these builds its payload in a tested helper (form → payload); add here only with such a test
    // 2026-11-29: 9 of 47 calls (forms whose payload is built from the form state)
    expect(unchecked).toEqual(['audit.export', 'campaigns.create', 'changes.submit', 'contacts.update', 'organizations.create',
      'organizations.update', 'users.create', 'users.update', 'vehicles.update'])
  })
})
