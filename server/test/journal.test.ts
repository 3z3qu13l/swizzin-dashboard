import { test } from 'node:test'
import assert from 'node:assert/strict'
import { line, rateLimit } from '../src/journal.ts'

test('a line names the event, then its fields as key=value', () => {
  assert.equal(
    line('action', { action: 'service.restart', app: 'sonarr', unit: 'sonarr', result: 'ok' }),
    'swizdash: action action=service.restart app=sonarr unit=sonarr result=ok',
  )
})

test('fields left undefined are not written', () => {
  assert.equal(line('refused', { kind: 'cross-site', site: undefined }), 'swizdash: refused kind=cross-site')
})

test('a value with spaces, quotes or an equals sign is quoted', () => {
  assert.equal(line('refused', { reason: 'Not installed' }), 'swizdash: refused reason="Not installed"')
  assert.equal(line('refused', { path: '/api/x=1' }), 'swizdash: refused path="/api/x=1"')
  assert.equal(line('refused', { path: '' }), 'swizdash: refused path=""')
})

test('a forged value cannot start a new line or run on forever', () => {
  const l = line('refused', { path: '/api/apps\nswizdash: action action=poweroff result=ok' })
  assert.ok(!l.includes('\n'))
  assert.equal(line('refused', { path: 'a'.repeat(500) }).length, 'swizdash: refused path='.length + 120)
})

test('the limiter lets `limit` lines through per window, then counts the others', () => {
  const r = rateLimit(2, 1000)
  assert.equal(r.take('token', 0), true)
  assert.equal(r.take('token', 10), true)
  assert.equal(r.take('token', 20), false)
  assert.equal(r.take('token', 30), false)
  assert.equal(r.dropped('token'), 2)
  // each key has its own count
  assert.equal(r.take('helper', 40), true)
  assert.equal(r.dropped('helper'), 0)
})

test('a new window lets lines through again, and drain resets the dropped count', () => {
  const r = rateLimit(1, 1000)
  assert.equal(r.take('token', 0), true)
  assert.equal(r.take('token', 500), false)
  assert.equal(r.take('token', 1000), true)
  // dropped lines are kept until drained, even across windows
  assert.equal(r.drain('token'), 1)
  assert.equal(r.drain('token'), 0)
  assert.equal(r.drain('unknown'), 0)
})
