import { test } from 'node:test'
import assert from 'node:assert/strict'
import { history } from '../src/history.ts'

test('history: an inherited key is not a range', () => {
  for (const range of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal(history(range), null)
})
