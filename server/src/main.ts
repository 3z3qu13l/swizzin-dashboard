// The HTTP server: routes under /api, the built web app, and the background sampler.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createReadStream, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream'
import { extname, join, normalize } from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { uptime } from 'node:os'
import { config } from './config.ts'
import { allowedUnit, appInfo, catalog, catalogApp, forgetStates, forgetVersion, listApps } from './apps.ts'
import { appUpdates, bandwidth, cpuHealth, eccErrors, listJobs, platform, raid, readJob, softwareUpdates, updates } from './extra.ts'
import { helper, helperJson, HelperError } from './helper.ts'
import { clearHistory, history, historyStats, startHistory } from './history.ts'
import { action, refused, type Fields } from './journal.ts'
import { cpuFreqMhz, cpuInfo, cpuTemp, disks, live, osInfo, rebootNeeded, sensors, startSampler } from './system.ts'
import { topProcesses } from './processes.ts'
import { keepAsleep, type SmartDisk } from './parse.ts'
import { cached, keyed, readText } from './util.ts'

const started = Date.now()
const version: string = (() => {
  try {
    return JSON.parse(readFileSync(join(config.root, 'package.json'), 'utf8')).version ?? 'dev'
  } catch {
    return 'dev'
  }
})()

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function send(res: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    // the page puts server times on its own clock with it (the Date header only has whole seconds)
    'x-server-time': String(Date.now()),
  })
  res.end(data)
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 64 * 1024) throw new HttpError(413, 'Request too large')
    chunks.push(c as Buffer)
  }
  if (!chunks.length) return {}
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return v && typeof v === 'object' ? v : {}
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
}

function tokenOk(req: IncomingMessage): boolean {
  if (!config.token) return false
  const got = Buffer.from(String(req.headers['x-swizdash-token'] ?? ''))
  const want = Buffer.from(config.token)
  return got.length === want.length && timingSafeEqual(got, want)
}

/** Who is signed in: nginx checks the password and sets this header, the token proves nginx sent it. The master is the admin. */
export interface Who {
  name: string
  admin: boolean
}

// An account with its home in /home/<name>, as box adduser makes: a name an admin added to /etc/htpasswd by hand,
// for one web page, is not let in. Read on every request (a small file): a user just added logs in at once.
// Looser than the helper, which wants a swizzin user (root's list): an account made by hand with a /home home and
// an htpasswd entry, both root's doing, sees the server's load (live, history, meta); the helper refuses it the rest.
async function hasHome(name: string): Promise<boolean> {
  return ((await readText(config.passwd)) ?? '').split('\n').some((l) => {
    const f = l.split(':')
    return f[0] === name && f[5] === `/home/${name}`
  })
}

async function whoOf(req: IncomingMessage): Promise<Who | null> {
  const name = String(req.headers['x-swizdash-user'] ?? '')
  if (!/^[a-z_][a-z0-9_.-]{0,31}$/.test(name)) return null
  if (name !== config.master && !(await hasHome(name))) return null
  return { name, admin: !!config.master && name === config.master }
}

/** Browsers always send these on cross-site requests, a forged form or fetch is refused. */
function sameOrigin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin' && site !== 'none') return false
  const origin = req.headers.origin
  if (origin) {
    // nginx passes the browser's Host as is, X-Forwarded-Host would be the client's word
    const host = req.headers.host
    try {
      if (new URL(origin).host !== host) return false
    } catch {
      return false
    }
  }
  return req.headers['content-type']?.startsWith('application/json') === true
}

/** The path without its query string, for the journal. */
const pathOf = (req: IncomingMessage) => (req.url ?? '').split('?')[0]

/** Runs a privileged action and journals what it did and how it ended. */
async function audited<T>(name: string, fields: Fields, fn: () => Promise<T>): Promise<T> {
  try {
    const r = await fn()
    action(name, { ...fields, result: 'ok' })
    return r
  } catch (e) {
    if (e instanceof HelperError) action(name, { ...fields, result: e.refused ? 'refused' : 'failed', reason: e.message })
    else action(name, { ...fields, result: 'failed' })
    throw e
  }
}

const awake = new Map<string, SmartDisk>()
const smart = cached(10 * 60_000, async () => {
  const r = await helperJson<{ available: boolean; disks: SmartDisk[] }>(['smart'], 60_000)
  return { ...r, disks: keepAsleep(r.disks, awake) }
})
interface Fail2banRaw {
  available: boolean
  jails?: unknown[]
  events?: { at: string; jail: string; ip: string }[]
  capped?: boolean
}
// log times are the server's local time, Node parses them in that same zone
const fail2ban = cached(60_000, async () => {
  const r = await helperJson<Fail2banRaw>(['fail2ban'], 60_000)
  return { ...r, events: r.events?.map((e) => ({ ...e, at: Date.parse(e.at) })).filter((e) => Number.isFinite(e.at)) }
})
const quota = cached(60_000, () => helperJson<unknown>(['quota']))
const downloads = cached(60_000, () => helperJson<unknown[]>(['downloads'], 30_000))
// a user's own: the helper checks the name again and reads nothing of the other users
const userQuota = keyed(60_000, (user: string) => helperJson<unknown>(['user', user, 'quota']))
const userDownloads = keyed(60_000, (user: string) => helperJson<unknown[]>(['user', user, 'downloads'], 30_000))

async function summary() {
  const [cpu, ds, temp, freq, sys, reboot, md, ecc] = await Promise.all([
    cpuInfo(),
    disks(),
    cpuTemp(),
    cpuFreqMhz(),
    osInfo(),
    rebootNeeded(),
    raid(),
    eccErrors(),
  ])
  const arrays = md.arrays.map(({ name, health }) => ({ name, health }))
  return { live: live(), cpu: { ...cpu, temp, freq }, disks: ds, os: sys, master: config.master, reboot, raid: arrays, memoryErrors: ecc?.uncorrected ?? 0 }
}

type Handler = (req: IncomingMessage, params: string[], url: URL, who: Who) => Promise<unknown>
const routes: { method: string; re: RegExp; h: Handler; users: boolean }[] = []
const add = (users: boolean, method: string, path: string, h: Handler) =>
  routes.push({ method, re: new RegExp(`^${path.replace(/:\w+/g, '([a-z0-9_.@-]+)')}$`), h, users })
/** A route for the admin only. Every route is, unless declared with userRoute: one forgotten stays closed. */
const route = (method: string, path: string, h: Handler) => add(false, method, path, h)
/** A route every swizzin user may call: the handler gives a user only what is theirs. */
const userRoute = (method: string, path: string, h: Handler) => add(true, method, path, h)

// boot: when the machine started, which tells a reboot from a restart of swizdash alone
userRoute('GET', '/api/meta', async (_r, _p, _u, who) => ({
  version,
  started,
  boot: Math.round(Date.now() - uptime() * 1000),
  // the master's name opens SSH too: only the master gets it
  master: who.admin ? config.master : null,
  user: who.name,
  admin: who.admin,
  categories: catalog.categories,
}))
route('GET', '/api/summary', summary)
// the server's load: every user sees it
userRoute('GET', '/api/live', async () => live())
route('GET', '/api/processes', topProcesses)
/** One line in the journal, and an answer the page does not ask again at once, unlike a 5xx. */
function readHistory<T>(read: () => T): T {
  try {
    return read()
  } catch (e) {
    console.error(`swizdash: the usage history cannot be read: ${e instanceof Error ? e.message : e}`)
    throw new HttpError(409, 'The usage history cannot be read: journalctl -u swizdash says why')
  }
}
userRoute('GET', '/api/history', async (_r, _p, url) => {
  const h = readHistory(() => history(url.searchParams.get('range') ?? '15m'))
  if (!h) throw new HttpError(400, 'Unknown range')
  return h
})
route('GET', '/api/history/stats', async () => readHistory(historyStats))
route('POST', '/api/history/clear', async () => {
  await audited('history.clear', {}, async () => clearHistory())
  return { ok: true }
})
route('GET', '/api/bandwidth', bandwidth)
route('GET', '/api/updates', async () => {
  const u = await updates()
  // not a 5xx: the page would ask again at once
  if (!u) throw new HttpError(409, 'apt could not list the updates: run apt list --upgradable over SSH to see why')
  return u
})
// apart from the apt list: it waits on GitHub, the page must not
route('GET', '/api/updates/software', () => softwareUpdates(version))
route('GET', '/api/updates/apps', () => appUpdates())
route('GET', '/api/system/hardware', async () => {
  const [p, s, r, h] = await Promise.all([platform(), sensors(), raid(), cpuHealth()])
  return { platform: p, sensors: s, raid: r, health: h }
})
route('GET', '/api/system/smart', smart)
route('GET', '/api/system/fail2ban', fail2ban)
userRoute('GET', '/api/system/quota', async (_r, _p, _u, who) => (who.admin ? quota() : userQuota(who.name)))
// the card only needs the counts, the list of torrents goes to the Downloads page
userRoute('GET', '/api/downloads', async (_r, _p, url, who) => {
  const list = (await (who.admin ? downloads() : userDownloads(who.name))) as { items?: unknown[] }[]
  return url.searchParams.get('items') === '0' ? list.map((d) => ({ ...d, items: [] })) : list
})
route('POST', '/api/system/power', async (req) => {
  const b = await body(req)
  if (b.action !== 'reboot' && b.action !== 'poweroff') throw new HttpError(400, 'Unknown action')
  if (b.confirm !== b.action) throw new HttpError(400, 'Not confirmed')
  const power = b.action
  await audited(`power.${power}`, {}, () => helper(['power', power]))
  return { ok: true }
})

userRoute('GET', '/api/apps', async (_r, _p, _u, who) => ({ apps: await listApps(who.admin ? null : who.name) }))
route('GET', '/api/apps/:id/info', async (_r, [id]) => {
  if (!catalogApp(id)) throw new HttpError(404, 'Unknown app')
  const { paths, apikey } = await appInfo(id)
  return { paths, apikey }
})
// the last lines of one of the app's units, read by the helper (the journal is root's)
// a user's own instances only (name@user), checked here and again by the helper
const ownUnit = (who: Who, unit: string) => who.admin || unit.endsWith(`@${who.name}`)
// 2 s per caller and unit: repeated or parallel requests share one root helper run instead of starting one each
const journalOf = keyed(2_000, (args: string) => helperJson(JSON.parse(args) as string[], 20_000))
userRoute('GET', '/api/apps/:id/journal', async (_r, [id], url, who) => {
  const app = catalogApp(id)
  if (!app) throw new HttpError(404, 'Unknown app')
  const unit = url.searchParams.get('unit') ?? ''
  if (!allowedUnit(app, unit) || !ownUnit(who, unit)) throw new HttpError(400, 'Unit not allowed')
  return journalOf(JSON.stringify(who.admin ? ['journal', unit] : ['user', who.name, 'journal', unit]))
})
userRoute('POST', '/api/apps/:id/service', async (req, [id], _u, who) => {
  const app = catalogApp(id)
  if (!app) throw new HttpError(404, 'Unknown app')
  const b = await body(req)
  const action = String(b.action ?? '')
  if (!['start', 'stop', 'restart'].includes(action)) throw new HttpError(400, 'Unknown action')
  // another user's unit is refused before anything is looked up
  if (b.unit && (!allowedUnit(app, String(b.unit)) || !ownUnit(who, String(b.unit)))) throw new HttpError(400, 'Unit not allowed')
  const rows = await listApps(who.admin ? null : who.name)
  const row = rows.find((r) => r.id === id)
  if (!row?.installed) throw new HttpError(409, 'Not installed')
  const units = b.unit ? [String(b.unit)] : row.units.map((u) => u.unit)
  if (!units.length) throw new HttpError(409, 'This app has no service')
  for (const u of units) if (!allowedUnit(app, u) || !ownUnit(who, u)) throw new HttpError(400, 'Unit not allowed')
  // in parallel: one after the other, two slow units would outlast nginx's proxy_read_timeout (180 s)
  const done = await Promise.allSettled(
    units.map((u) =>
      audited(`service.${action}`, { app: id, unit: u, user: who.name }, () =>
        helper(who.admin ? ['service', action, u] : ['user', who.name, 'service', action, u], 120_000),
      ),
    ),
  )
  forgetVersion(id)
  forgetStates(null)
  if (!who.admin) forgetStates(who.name)
  for (const u of units) {
    journalOf.forget(JSON.stringify(['journal', u]))
    journalOf.forget(JSON.stringify(['user', who.name, 'journal', u]))
  }
  const failed = done.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
  return { ok: true }
})

route('GET', '/api/jobs', async () => listJobs())
// the settings saved before each removal from the page, root's only: the helper lists them
route('GET', '/api/backups', async () => helperJson(['backups']))
route('GET', '/api/jobs/:id', async (_r, [id]) => {
  const j = await readJob(id, true)
  if (!j) throw new HttpError(404, 'Unknown job')
  return j
})
route('POST', '/api/jobs', async (req) => {
  const b = await body(req)
  const kind = String(b.kind ?? '')
  const app = String(b.app ?? '')
  if (kind !== 'install' && kind !== 'remove') throw new HttpError(400, 'Unknown job')
  if (!catalogApp(app)) throw new HttpError(404, 'Unknown app')
  const id = await audited(`job.${kind}`, { app }, async () => (await helper(['job', kind, app])).trim())
  forgetVersion(app, { reinstalled: true })
  return { id }
})

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
}

async function serveStatic(res: ServerResponse, pathname: string): Promise<void> {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    throw new HttpError(400, 'Bad path')
  }
  const rel = normalize(decoded).replace(/^([/\\])+/, '')
  let file = join(config.publicDir, rel)
  if (!file.startsWith(config.publicDir)) throw new HttpError(404, 'Not found')
  let s = await stat(file).catch(() => null)
  const asset = /^assets[/\\]/.test(rel)
  // client-side routes fall back to the app shell, but not a missing asset: a page opened before an update asks for the old ones
  if (!s?.isFile()) {
    if (asset) throw new HttpError(404, 'Not found')
    file = join(config.publicDir, 'index.html')
    s = await stat(file).catch(() => null)
    if (!s) throw new HttpError(404, 'Not found')
  }
  res.writeHead(200, {
    'content-type': types[extname(file)] ?? 'application/octet-stream',
    'content-length': s.size,
    'cache-control': asset ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  // a file removed between stat and open must not crash the server
  pipeline(createReadStream(file), res, () => undefined)
}

const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff')
  res.setHeader('referrer-policy', 'same-origin')
  // only swizdash's own files run; styles may be inline (React and Radix set style attributes).
  // frame-ancestors 'none' forbids framing; no X-Frame-Options here: swizzin's ssl-params.conf
  // already sends one, and a second, different value would conflict with it
  res.setHeader(
    'content-security-policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  )
  try {
    if (!tokenOk(req)) {
      // never the token itself: only whether one came
      refused('token', { method: req.method, path: pathOf(req), token: req.headers['x-swizdash-token'] ? 'wrong' : 'missing' })
      throw new HttpError(403, 'Forbidden')
    }
    const who = await whoOf(req)
    if (!who) {
      refused('user', { method: req.method, path: pathOf(req), user: req.headers['x-swizdash-user'] ? 'unknown' : 'missing' })
      // no name: an nginx config older than this swizdash, which box upgrade swizdash writes again
      throw new HttpError(403, req.headers['x-swizdash-user'] ? 'Forbidden' : 'nginx does not pass the user name: run box update, then box upgrade swizdash')
    }
    const url = new URL(req.url ?? '/', 'http://local')
    if (!url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed')
      await serveStatic(res, url.pathname)
      return
    }
    if (req.method === 'POST' && !sameOrigin(req)) {
      refused('cross-site', { method: req.method, path: url.pathname, site: req.headers['sec-fetch-site'] })
      throw new HttpError(403, 'Cross-site request refused')
    }
    for (const r of routes) {
      if (r.method !== req.method) continue
      const m = r.re.exec(url.pathname)
      if (!m) continue
      if (!r.users && !who.admin) {
        refused('role', { method: req.method, path: url.pathname, user: who.name })
        throw new HttpError(403, 'Only the admin can do this')
      }
      send(res, 200, await r.h(req, m.slice(1), url, who))
      return
    }
    throw new HttpError(404, 'Not found')
  } catch (e) {
    if (res.headersSent) {
      res.destroy()
      return
    }
    if (e instanceof HttpError) {
      // a request that would have changed something, refused before it ran (403s are journaled where they are thrown)
      if (req.method === 'POST' && e.status !== 403) refused('request', { method: req.method, path: pathOf(req), status: e.status, reason: e.message })
      send(res, e.status, { error: e.message })
    } else if (e instanceof HelperError) {
      send(res, 409, { error: e.message })
    } else {
      console.error(e)
      send(res, 500, { error: 'Internal error' })
    }
  }
})

if (!config.token) {
  console.error('swizdash: no token, every request would be refused (see SWIZDASH_TOKEN_FILE)')
  process.exit(1)
}

startSampler()
startHistory()

if (config.port) {
  server.listen(config.port, '127.0.0.1', () => console.log(`swizdash ${version} on 127.0.0.1:${config.port}`))
} else if (process.env.LISTEN_FDS === '1' && process.env.LISTEN_PID === String(process.pid)) {
  // systemd opens the socket (swizdash.socket): this process never needs the www-data group
  server.listen({ fd: 3 }, () => console.log(`swizdash ${version} on the socket from systemd`))
} else {
  console.error('swizdash: start it with swizdash.socket, or set SWIZDASH_PORT')
  process.exit(1)
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => server.close(() => process.exit(0)))
