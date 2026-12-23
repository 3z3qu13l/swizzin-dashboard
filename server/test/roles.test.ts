import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/** Starts the server on a free port with a token, a passwd and a public folder of its own; stopped after the test. */
async function start(t: TestContext, env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-roles-'))
  writeFileSync(join(dir, 'token'), 'secret')
  mkdirSync(join(dir, 'public'))
  writeFileSync(join(dir, 'public', 'index.html'), 'index')
  mkdirSync(join(dir, 'public', 'assets'))
  writeFileSync(join(dir, 'public', 'assets', 'app-1.js'), 'app')
  // bob is a swizzin user, guest only a name added to /etc/htpasswd by hand
  writeFileSync(
    join(dir, 'passwd'),
    'admin:x:1000:1000::/home/admin:/bin/bash\nbob:x:1001:1001::/home/bob:/bin/bash\nguest:x:1002:1002::/var/guest:/usr/sbin/nologin\n',
  )
  const port = 20000 + Math.floor(Math.random() * 20000)
  const server = spawn(process.execPath, [new URL('../src/main.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')], {
    env: {
      ...process.env,
      SWIZDASH_ROOT: new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
      SWIZDASH_PORT: String(port),
      SWIZDASH_TOKEN_FILE: join(dir, 'token'),
      SWIZDASH_DATA: dir,
      SWIZDASH_PASSWD: join(dir, 'passwd'),
      SWIZDASH_MASTER: 'admin',
      SWIZDASH_PUBLIC: join(dir, 'public'),
      ...env,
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
  const ask = (method: string, path: string, user?: string, headers: Record<string, string> = {}, data?: string) =>
    fetch(`http://127.0.0.1:${port}${path.replace(':id', 'rtorrent')}`, {
      method,
      headers: { 'x-swizdash-token': 'secret', 'content-type': 'application/json', ...(user ? { 'x-swizdash-user': user } : {}), ...headers },
      body: method === 'POST' ? (data ?? '{}') : undefined,
    })
  // fetch resolves dot segments itself: a path that must reach the server as written goes through http.request
  const raw = (path: string) =>
    new Promise<string>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path, headers: { 'x-swizdash-token': 'secret', 'x-swizdash-user': 'admin' } }, (res) => {
        let text = ''
        res.on('data', (c: Buffer) => (text += c.toString()))
        res.on('end', () => resolve(text))
      })
        .on('error', reject)
        .end()
    })
  return Object.assign(ask, { raw })
}

test('the server refuses every admin route to another user, and a request without a user', async (t) => {
  const ask = await start(t)
  const admin = declared('route')
  assert.ok(admin.length > 10)
  for (const r of admin) {
    const [method, path] = r.split(' ')
    const res = await ask(method, path, 'bob')
    assert.equal(res.status, 403, `${r} answered ${res.status} to a user`)
    assert.equal(((await res.json()) as { error: string }).error, 'Only the admin can do this', r)
  }
  const none = await ask('GET', '/api/meta')
  assert.equal(none.status, 403, 'no user')
  assert.match(((await none.json()) as { error: string }).error, /box upgrade swizdash/)
  assert.equal((await ask('GET', '/api/meta', 'Bob;')).status, 403, 'not a user name')
  assert.equal((await ask('GET', '/api/meta', 'guest')).status, 403, 'not a swizzin user')
  assert.equal((await ask('GET', '/api/meta', 'carol')).status, 403, 'no account')
  const meta = (await (await ask('GET', '/api/meta', 'bob')).json()) as { user: string; admin: boolean; master: string | null }
  assert.equal(meta.user, 'bob')
  assert.equal(meta.admin, false)
  assert.equal(meta.master, null)
  assert.equal(((await (await ask('GET', '/api/meta', 'admin')).json()) as { admin: boolean }).admin, true)
  // a user's journal and service requests name only their own instances
  assert.equal((await ask('GET', '/api/apps/rtorrent/journal?unit=rtorrent@admin', 'bob')).status, 400)
})

test('the server refuses a request without the token, or with a wrong one', async (t) => {
  const ask = await start(t)
  assert.equal((await ask('GET', '/api/meta', 'admin')).status, 200)
  assert.equal((await ask('GET', '/api/meta', 'admin', { 'x-swizdash-token': '' })).status, 403, 'no token')
  assert.equal((await ask('GET', '/api/meta', 'admin', { 'x-swizdash-token': 'secre' })).status, 403, 'shorter token')
  assert.equal((await ask('GET', '/api/meta', 'admin', { 'x-swizdash-token': 'secrets' })).status, 403, 'longer token')
  assert.equal((await ask('GET', '/api/meta', 'admin', { 'x-swizdash-token': 'Secret' })).status, 403, 'wrong token')
})

test('a POST from another site, or that is not JSON, is refused before it runs', async (t) => {
  const ask = await start(t)
  const post = (headers: Record<string, string>) => ask('POST', '/api/apps/:id/service', 'admin', headers, '{"action":"stop"}')
  const refused = async (headers: Record<string, string>, why: string) => {
    const res = await post(headers)
    assert.equal(res.status, 403, why)
    assert.equal(((await res.json()) as { error: string }).error, 'Cross-site request refused', why)
  }
  await refused({ 'sec-fetch-site': 'cross-site' }, 'cross-site')
  await refused({ 'sec-fetch-site': 'same-site' }, 'same-site')
  await refused({ origin: 'https://evil.example' }, 'other origin')
  await refused({ origin: 'null' }, 'null origin')
  await refused({ 'content-type': 'text/plain' }, 'not JSON')
  // what a page of the dashboard itself sends gets past the check, to the action's own (an unknown action runs nothing)
  const ok = await ask('POST', '/api/apps/:id/service', 'admin', { 'sec-fetch-site': 'same-origin' }, '{"action":"x"}')
  assert.equal(ok.status, 400)
  assert.equal(((await ok.json()) as { error: string }).error, 'Unknown action')
})

test("a user cannot act on another user's unit, and a request body has a size limit", async (t) => {
  const ask = await start(t)
  const res = await ask('POST', '/api/apps/:id/service', 'bob', {}, '{"action":"stop","unit":"rtorrent@admin"}')
  assert.equal(res.status, 400)
  assert.equal(((await res.json()) as { error: string }).error, 'Unit not allowed')
  assert.equal((await ask('POST', '/api/apps/:id/service', 'admin', {}, JSON.stringify({ action: 'x'.repeat(70_000) }))).status, 413)
})

test('files outside the public folder and odd job ids are never served', async (t) => {
  const ask = await start(t)
  for (const path of ['/../token', '/%2e%2e/token', '/..%2ftoken', '/%2e%2e%2f%2e%2e%2ftoken', '/..\\token'])
    assert.notEqual(await ask.raw(path), 'secret', path)
  // ids the router lets through, for readJob's own check
  for (const id of ['..', '.job', '1-install-x..', '1-install-.', 'nope']) assert.equal((await ask('GET', `/api/jobs/${id}`, 'admin')).status, 404, id)
})

test('a missing asset is a 404 that is not kept, a page of the app is index.html', async (t) => {
  const ask = await start(t)
  const asset = await ask('GET', '/assets/app-1.js', 'admin')
  assert.equal(await asset.text(), 'app')
  assert.match(asset.headers.get('cache-control') ?? '', /immutable/)
  for (const path of ['/assets/app-0.js', '/assets/']) {
    const missing = await ask('GET', path, 'admin')
    assert.equal(missing.status, 404, path)
    assert.equal(missing.headers.get('cache-control'), 'no-store', path)
  }
  const page = await ask('GET', '/system', 'admin')
  assert.equal(page.status, 200)
  assert.equal(await page.text(), 'index')
  assert.equal(page.headers.get('cache-control'), 'no-cache')
})

test('updates answer an error the page can show when apt fails', async (t) => {
  // no program is found: apt cannot run
  const ask = await start(t, { PATH: tmpdir() })
  const res = await ask('GET', '/api/updates', 'admin')
  assert.equal(res.status, 409)
  assert.match(((await res.json()) as { error: string }).error, /^apt could not list the updates/)
})

test('the summary has the name and health of every RAID array', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-mdstat-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const mdstat = join(dir, 'mdstat')
  writeFileSync(
    mdstat,
    'Personalities : [raid1]\nmd0 : active raid1 sdb1[1] sda1[0]\n      1000 blocks [2/2] [UU]\n\nmd1 : active raid1 sda2[0]\n      1000 blocks [2/1] [U_]\n\nunused devices: <none>\n',
  )
  const ask = await start(t, { SWIZDASH_MDSTAT: mdstat })
  const summary = (await (await ask('GET', '/api/summary', 'admin')).json()) as { raid: unknown }
  assert.deepEqual(summary.raid, [
    { name: 'md0', health: 'healthy' },
    { name: 'md1', health: 'degraded' },
  ])
})
