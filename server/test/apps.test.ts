import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import type { UnitState } from '../src/parse.ts'

// apps.ts reads the catalog and the master from the environment when it loads
process.env.SWIZDASH_ROOT = fileURLToPath(new URL('../..', import.meta.url))
process.env.SWIZDASH_MASTER = 'admin'
const { catalogApp, unitsOf } = await import('../src/apps.ts')

const state = (unit: string, user: string | null, active: string, enabled: string): [string, UnitState] => [unit, { unit, user, active, sub: '', enabled }]
const states = new Map([
  state('rtorrent@admin', 'admin', 'active', 'enabled'),
  state('rtorrent@bob', 'bob', 'active', 'enabled'),
  state('rtorrent@carol', 'carol', 'inactive', 'disabled'),
  state('sonarr', null, 'active', 'enabled'),
])
const names = (s: UnitState[]) => s.map((u) => u.unit).sort()

test("a user sees only their own live instances, never another user's or a single-instance app", () => {
  const rtorrent = catalogApp('rtorrent')!
  const sonarr = catalogApp('sonarr')!
  assert.deepEqual(names(unitsOf(rtorrent, states, 'bob')), ['rtorrent@bob'])
  assert.deepEqual(names(unitsOf(rtorrent, states, 'carol')), [], 'stopped and disabled: not theirs to see')
  assert.deepEqual(names(unitsOf(sonarr, states, 'bob')), [])
})

test("the admin sees every live instance and the master's own", () => {
  assert.deepEqual(names(unitsOf(catalogApp('rtorrent')!, states, null)), ['rtorrent@admin', 'rtorrent@bob'])
  assert.deepEqual(names(unitsOf(catalogApp('sonarr')!, states, null)), ['sonarr'])
})
