import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Every route is the admin's unless main.ts declares it with userRoute: these are the only ones another user may call.
const userRoutes = [
  'GET /api/meta',
  'GET /api/live',
  'GET /api/history',
  'GET /api/system/quota',
  'GET /api/downloads',
  'GET /api/apps',
  'GET /api/apps/:id/journal',
  'POST /api/apps/:id/service',
]

const source = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
const declared = (fn: string) => [...source.matchAll(new RegExp(`^${fn}\\('(GET|POST)', '([^']+)'`, 'gm'))].map((m) => `${m[1]} ${m[2]}`)

test('the routes open to every user are the ones listed here', () => {
  assert.deepEqual(declared('userRoute').sort(), [...userRoutes].sort())
})

test('the server refuses every admin route to another user, and a request without a user', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-roles-'))
  writeFileSync(join(dir, 'token'), 'secret')
  const port = 20000 + Math.floor(Math.random() * 20000)
  const server = spawn(process.execPath, [new URL('../src/main.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], {
    env: {
      ...process.env,
      SWIZDASH_ROOT: new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
      SWIZDASH_PORT: String(port),
      SWIZDASH_TOKEN_FILE: join(dir, 'token'),
      SWIZDASH_DATA: dir,
      SWIZDASH_MASTER: 'admin',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  // the folder holds the server's history database: removed once the server has exited
  const exited = new Promise((resolve) => server.on('exit', resolve))
  t.after(async () => {
    server.kill()
    await exited
    rmSync(dir, { recursive: true, force: true })
  })
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (d: Buffer) => d.toString().includes(`127.0.0.1:${port}`) && resolve())
    server.on('exit', (code) => reject(new Error(`the server exited (${code})`)))
  })
  const ask = (method: string, path: string, user?: string) =>
    fetch(`http://127.0.0.1:${port}${path.replace(':id', 'rtorrent')}`, {
      method,
      headers: { 'x-swizdash-token': 'secret', 'content-type': 'application/json', ...(user ? { 'x-swizdash-user': user } : {}) },
      body: method === 'POST' ? '{}' : undefined,
    })
  const admin = declared('route')
  assert.ok(admin.length > 10)
  for (const r of admin) {
    const [method, path] = r.split(' ')
    const res = await ask(method, path, 'bob')
    assert.equal(res.status, 403, `${r} answered ${res.status} to a user`)
    assert.equal(((await res.json()) as { error: string }).error, 'Only the admin can do this', r)
  }
  assert.equal((await ask('GET', '/api/meta')).status, 403, 'no user')
  assert.equal((await ask('GET', '/api/meta', 'Bob;')).status, 403, 'not a user name')
  const meta = (await (await ask('GET', '/api/meta', 'bob')).json()) as { user: string; admin: boolean }
  assert.equal(meta.user, 'bob')
  assert.equal(meta.admin, false)
  assert.equal(((await (await ask('GET', '/api/meta', 'admin')).json()) as { admin: boolean }).admin, true)
  // a user's journal and service requests name only their own instances
  assert.equal((await ask('GET', '/api/apps/rtorrent/journal?unit=rtorrent@admin', 'bob')).status, 400)
})
