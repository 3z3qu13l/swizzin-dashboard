import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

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
  let output = ''
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (d: Buffer) => {
      output += d.toString()
      if (output.includes(`127.0.0.1:${port}`)) resolve()
    })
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
  return Object.assign(ask, { raw, output: () => output })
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

test('the summary counts the uncorrected memory errors of every controller', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-edac-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [mc, errors] of [
    ['mc0', '2'],
    ['mc1', '1'],
  ]) {
    mkdirSync(join(dir, mc))
    writeFileSync(join(dir, mc, 'ue_count'), `${errors}\n`)
    writeFileSync(join(dir, mc, 'ce_count'), '7\n')
  }
  const errors = async (edac: string) =>
    ((await (await (await start(t, { SWIZDASH_EDAC: edac }))('GET', '/api/summary', 'admin')).json()) as { memoryErrors: number }).memoryErrors
  assert.equal(await errors(dir), 3)
  assert.equal(await errors(join(dir, 'none')), 0)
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

test('two chips of the same driver are told apart', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-hwmon-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const [chip, name, label] of [
    ['hwmon0', 'nvme', 'Composite'],
    ['hwmon1', 'nvme', 'Composite'],
    ['hwmon2', 'coretemp', 'Core 0'],
  ]) {
    mkdirSync(join(dir, chip))
    writeFileSync(join(dir, chip, 'name'), `${name}\n`)
    writeFileSync(join(dir, chip, 'temp1_label'), `${label}\n`)
    writeFileSync(join(dir, chip, 'temp1_input'), '40000\n')
  }
  const ask = await start(t, { SWIZDASH_HWMON: dir })
  const { sensors } = (await (await ask('GET', '/api/system/hardware', 'admin')).json()) as { sensors: { id: string; chip: string }[] }
  assert.deepEqual(sensors.map((s) => [s.id, s.chip]).sort(), [
    ['hwmon0-temp1_input', 'nvme (hwmon0)'],
    ['hwmon1-temp1_input', 'nvme (hwmon1)'],
    ['hwmon2-temp1_input', 'coretemp'],
  ])
})

test('a damaged usage history is set aside, and the server starts on a new one', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-history-'))
  const damaged = 'not a database'.repeat(1000)
  writeFileSync(join(dir, 'history.db'), damaged)
  const ask = await start(t, { SWIZDASH_DATA: dir })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const res = await ask('GET', '/api/history/stats', 'admin')
  assert.equal(res.status, 200)
  assert.equal(((await res.json()) as { raw: number }).raw, 0)
  assert.equal(readFileSync(join(dir, 'history.db.damaged'), 'utf8'), damaged)
})

test('a data folder that cannot be used costs the charts, not the dashboard, and moves nothing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // SQLite cannot open a folder: like a full disk or missing rights, this is no damaged file
  mkdirSync(join(dir, 'history.db'))
  const ask = await start(t, { SWIZDASH_DATA: dir })
  assert.equal((await ask('GET', '/api/meta', 'admin')).status, 200)
  assert.equal((await ask('GET', '/api/history', 'admin')).status, 409)
  assert.equal(existsSync(join(dir, 'history.db.damaged')), false)
})

test("without the helper's list of box scripts, the apps show with no install or removal", async (t) => {
  // no program is found: sudo cannot run
  const ask = await start(t, { PATH: tmpdir() })
  const res = await ask('GET', '/api/apps', 'admin')
  assert.equal(res.status, 200)
  const { apps } = (await res.json()) as { apps: { id: string; canInstall: boolean; canRemove: boolean; note: string | null }[] }
  assert.ok(apps.length > 50)
  assert.ok(apps.every((a) => !a.canInstall && !a.canRemove))
  assert.match(apps.find((a) => a.id === 'sonarr')?.note ?? '', /could not list the scripts of box/)
})

const noRights = process.getuid?.() === 0 && 'root may write any file'

test('a history file without write rights is told, and written again once it has them', { skip: noRights }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'swizdash-history-'))
  const file = join(dir, 'history.db')
  const db = new DatabaseSync(file)
  for (const table of ['raw', 'rollup']) db.exec(`CREATE TABLE ${table} (ts INTEGER PRIMARY KEY, cpu, iowait, load1, mem, swap, rx, tx)`)
  db.close()
  chmodSync(file, 0o444)
  const ask = await start(t, { SWIZDASH_DATA: dir })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  assert.equal((await ask('GET', '/api/history', 'admin')).status, 409)
  chmodSync(file, 0o644)
  assert.equal((await ask('GET', '/api/history', 'admin')).status, 200)
})

test(
  'a refusal of the helper and a failure are told apart in the journal, with their reason',
  { skip: process.platform !== 'linux' && 'needs a fake sudo' },
  async (t) => {
    const bin = mkdtempSync(join(tmpdir(), 'swizdash-sudo-'))
    t.after(() => rmSync(bin, { recursive: true, force: true }))
    const ask = await start(t, { PATH: `${bin}:${process.env.PATH}` })
    // nginx: the real helper would refuse it too, were the fake sudo not found
    const install = async (sudo: string) => {
      writeFileSync(join(bin, 'sudo'), `#!/bin/sh\n${sudo}\n`, { mode: 0o755 })
      const res = await ask('POST', '/api/jobs', 'admin', {}, '{"kind":"install","app":"nginx"}')
      const line = ask.output().trim().split('\n').at(-1) ?? ''
      return [res.status, ((await res.json()) as { error: string }).error, /result=(\w+)/.exec(line)?.[1]]
    }
    assert.deepEqual(await install("echo 'swizdash-helper: not now' >&2; exit 2"), [409, 'not now', 'refused'])
    assert.deepEqual(await install("echo 'swizdash-helper: it broke' >&2; exit 1"), [409, 'it broke', 'failed'])
    assert.deepEqual(await install("echo 'sudo: a password is required' >&2; exit 1"), [409, 'The helper failed (exit code 1)', 'failed'])
  },
)
