// VC-ADR-077 file-size check: node --test scripts/check-file-size.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { judge, measure } from './check-file-size.mjs'

const limits = { warn: { lines: 3, chars: 30 }, fail: { lines: 5, chars: 50 } }

test('FS-01 lines and characters are counted the same with CRLF or LF; a Thai letter is one character', () => {
  assert.deepEqual(measure('a\r\nb\r\n'), { lines: 2, chars: 3 })
  assert.deepEqual(measure('a\nb\n'), { lines: 2, chars: 3 })
  assert.deepEqual(measure('รถ'), { lines: 1, chars: 2 })
  assert.deepEqual(measure(''), { lines: 0, chars: 0 })
})

test('FS-02 a new file: ok, warn over the warn limit, fail over the fail limit (lines OR characters)', () => {
  assert.equal(judge({ lines: 3, chars: 30 }, limits).level, 'ok')
  assert.equal(judge({ lines: 4, chars: 10 }, limits).level, 'warn')
  assert.equal(judge({ lines: 1, chars: 31 }, limits).level, 'warn')
  assert.equal(judge({ lines: 6, chars: 10 }, limits).level, 'fail')
  assert.equal(judge({ lines: 1, chars: 51 }, limits).level, 'fail') // a few very long lines are still a big file
})

test('FS-03 a baselined file may stay or shrink, never grow', () => {
  const base = { lines: 8, chars: 80 }
  assert.equal(judge({ lines: 8, chars: 80 }, limits, base).level, 'warn')
  assert.equal(judge({ lines: 2, chars: 20 }, limits, base).level, 'ok')
  assert.equal(judge({ lines: 9, chars: 70 }, limits, base).level, 'fail')
  assert.equal(judge({ lines: 7, chars: 81 }, limits, base).level, 'fail')
})
