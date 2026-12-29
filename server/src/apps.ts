// The app catalog, the state of each app's systemd units and its installed version.

import { readFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { config } from './config.ts'
import { helperJson, HelperError } from './helper.ts'
import { cached, keyed, readText, run, sh } from './util.ts'
import { allowedUnit as allowedUnitOf, firstMatch, parseSystemctlShow, statusOf, type Status, type UnitState } from './parse.ts'

/**
 * One entry of catalog/apps.json, the reference for its format. The server, the root helper
 * (helper/swizdash-helper) and server/test/catalog.test.ts read it. {user}, the master, is replaced
 * in paths, apikey.file and version.arr only.
 */
export interface CatalogApp {
  /** name of the swizzin install script, and of its /install/.<id>.lock */
  id: string
  name: string
  /** one of the catalog's `categories` */
  category: string
  desc: string
  /** systemd units the page shows and controls; a trailing @ is a per-user template (name@user) */
  units: string[]
  /** path of the app on the main nginx site, null when it has none */
  web: string | null
  /** app on its own public port: fixed, or the listen port of its nginx site */
  link?: { scheme: 'http' | 'https'; port?: number; site?: string; path: string }
  /** labelled files and folders shown in the app's details; config and data are also what a removal from the page backs up */
  paths: Record<string, string>
  /** the API key shown in the details: `key` read from `file`, of type xml, yaml, ini or json */
  apikey?: { file: string; type: string; key: string }
  /**
   * how the installed version is read, the first field set wins:
   * dpkg (package name); cmd + re (command output and the regex capturing the version, the first line without re;
   * run as swizdash, so a program in a home it cannot read has no version);
   * git (checkout, git describe run by the helper as the checkout's owner); json + key; file (its whole content);
   * arr + api (the *arr config.xml, read for Port and UrlBase, and the API version: the helper asks /api/<api>/system/status
   * with the key from apikey, which it needs)
   */
  version?: { dpkg?: string; cmd?: string; re?: string; git?: string; json?: string; key?: string; file?: string; arr?: string; api?: string }
  /** where the newest version is read: an apt package, or a GitHub repository's latest release (needs version, wins over apt).
   *  Without it, version.dpkg is checked against apt. */
  latest?: { apt?: string; github?: string }
  /** the installer asks questions: only box over SSH installs it */
  interactive?: boolean
  /** the removal script asks questions: only box over SSH removes it */
  removeInteractive?: boolean
  /** managed with box over SSH only (nginx, quota, swizdash): never installed or removed from the page */
  core?: boolean
  /**
   * a web page without a service that shows each user their own (ruTorrent, a torrent client's directory listing):
   * listed for every user. Other apps are listed for a user only through their own instance of a `name@` unit.
   */
  perUser?: boolean
  /**
   * an entry without a swizzin script of its own (a torrent client's directory listing): installed when
   * every one of these /install/.<id>.lock exists, instead of its own; list the app whose script writes
   * its nginx location (ruTorrent for /rtorrent.downloads). Keep it `core`. Entries that share
   * latest.github get one row in the updates, named after the repository.
   */
  requires?: string[]
  /**
   * the command that installs the newer version, when it is not `box upgrade <id>`, or apt's for the one package of
   * `version.dpkg`: an app may have several. `box update` only installs a release once swizzin pins it, as for swizdash.
   */
  upgrade?: string
}

interface Catalog {
  categories: string[]
  apps: CatalogApp[]
}

export const catalog: Catalog = JSON.parse(readFileSync(config.catalog, 'utf8')) as Catalog
const byId = new Map(catalog.apps.map((a) => [a.id, a]))

export function catalogApp(id: string): CatalogApp | undefined {
  return byId.get(id)
}

/** the swizzin locks, and the catalog entries whose `requires` locks are all there */
export async function installedIds(): Promise<Set<string>> {
  const out = new Set<string>()
  try {
    for (const f of await readdir('/install')) {
      const m = /^\.(.+)\.lock$/.exec(f)
      if (m) out.add(m[1])
    }
  } catch {
    // not a swizzin server
  }
  for (const a of catalog.apps) if (a.requires?.every((id) => out.has(id))) out.add(a.id)
  return out
}

/** one systemctl call for every unit of the installed apps; `user`: also that user's instances */
async function unitStates(apps: CatalogApp[], user: string | null): Promise<Map<string, UnitState>> {
  const loaded = await run('systemctl', ['list-units', '--all', '--plain', '--no-legend', '--type=service'])
  const loadedNames = loaded.stdout
    .split('\n')
    .map((l) => l.trim().split(/\s+/)[0])
    .filter(Boolean)
  const wanted = new Set<string>()
  for (const app of apps) {
    for (const u of app.units) {
      if (u.endsWith('@')) {
        if (config.master) wanted.add(`${u}${config.master}.service`)
        if (user) wanted.add(`${u}${user}.service`)
        for (const n of loadedNames) if (n.startsWith(u) && n.endsWith('.service')) wanted.add(n)
      } else {
        wanted.add(`${u}.service`)
      }
    }
  }
  if (!wanted.size) return new Map()
  const show = await run('systemctl', ['show', '--property=Id,ActiveState,SubState,UnitFileState,LoadState', ...wanted], 15_000)
  return parseSystemctlShow(show.stdout)
}

/**
 * Unit states per viewer ('' for the admin, else the user). Every open page polls /api/apps: a burst of requests,
 * from one user or several tabs, shares one pair of systemctl calls. Forgotten after a service action.
 */
const statesOf = keyed(2_000, async (user: string) => {
  const installed = await installedIds()
  return unitStates(
    catalog.apps.filter((a) => installed.has(a.id)),
    user || null,
  )
})
export const forgetStates = (user: string | null) => statesOf.forget(user ?? '')

/** `user`: only that user's own instances, enabled or running */
export function unitsOf(app: CatalogApp, states: Map<string, UnitState>, user: string | null): UnitState[] {
  const out: UnitState[] = []
  for (const u of app.units) {
    if (u.endsWith('@')) {
      for (const [name, s] of states) {
        if (!name.startsWith(u)) continue
        const live = s.enabled === 'enabled' || s.active !== 'inactive'
        // a template instance counts once it is enabled or running
        if (user ? s.user === user && live : live || s.user === config.master) out.push(s)
      }
    } else if (!user) {
      const s = states.get(u)
      if (s) out.push(s)
    }
  }
  return out
}

/** local port of the app, from its nginx config */
async function portOf(app: CatalogApp): Promise<number | null> {
  if (app.link?.port) return app.link.port
  const conf = await readText(`/etc/nginx/apps/${app.id}.conf`)
  const direct = conf && /proxy_pass\s+https?:\/\/(?:127\.0\.0\.1|localhost):(\d+)/.exec(conf)
  if (direct) return Number(direct[1])
  if (conf && /\$remote_user\.(\w+)/.test(conf) && config.master) {
    const name = /\$remote_user\.(\w+)/.exec(conf)![1]
    const up = await readText(`/etc/nginx/conf.d/swizzin-${config.master}.${name}.conf`)
    const m = up && /server\s+(?:127\.0\.0\.1|localhost):(\d+)/.exec(up)
    if (m) return Number(m[1])
  }
  return null
}

/** the public port of an app outside the main site */
async function linkOf(app: CatalogApp): Promise<AppRow['link']> {
  const l = app.link
  if (!l) return null
  let port = l.port ?? null
  if (l.site && /^[a-z0-9-]+$/.test(l.site)) {
    const conf = await readText(`/etc/nginx/sites-enabled/${l.site}`)
    const m = conf && /listen\s+(\d+)/.exec(conf)
    port = m ? Number(m[1]) : null
  }
  return port ? { scheme: l.scheme, port, path: l.path } : null
}

/** installed version, without root. *arr apps answer through the helper (appinfo). */
// no version (an app still starting) is asked again a minute later, not in 30
export const appVersion = keyed(
  (v: string | null) => (v === null ? 60_000 : 30 * 60_000),
  async (id: string): Promise<string | null> => {
    const v = byId.get(id)?.version
    if (!v) return null
    if (v.dpkg) {
      const r = await run('dpkg-query', ['-W', '-f=${Version}', v.dpkg])
      return r.ok && r.stdout ? r.stdout.replace(/^\d+:/, '').replace(/[-+~].*$/, '') : null
    }
    if (v.cmd) {
      const r = await sh(`${v.cmd} 2>&1`, 10_000)
      return firstMatch(r.stdout, v.re)
    }
    if (v.git) {
      // checkouts belong to other users: the helper runs git describe as the owner
      const info = await appInfo(id)
      return info.version?.trim().replace(/^v/, '') || null
    }
    if (v.json && v.key) {
      try {
        return String(JSON.parse((await readText(v.json)) ?? '{}')[v.key] ?? '') || null
      } catch {
        return null
      }
    }
    if (v.file) return (await readText(v.file))?.trim().replace(/^v/, '') || null
    if (v.arr) {
      const info = await appInfo(id)
      return info.version
    }
    return null
  },
)

export interface AppInfo {
  paths: Record<string, { path: string; exists: boolean }>
  apikey: string | null
  version: string | null
}

export const appInfo = keyed(60_000, (id: string) => helperJson<AppInfo>(['appinfo', id]))

export interface AppRow {
  id: string
  name: string
  category: string
  desc: string
  installed: boolean
  status: Status
  units: UnitState[]
  web: string | null
  port: number | null
  /** own public port, when the app is not under the main site */
  link: { scheme: string; port: number; path: string } | null
  version: string | null
  canInstall: boolean
  canRemove: boolean
  /** nginx and swizdash itself carry the dashboard: restart only */
  canStop: boolean
  hasScripts: { install: boolean; remove: boolean }
  note: string | null
  /** installed entries that need this app (`requires`): they stop working without it */
  usedBy: string[]
  /** the catalog knows its settings files: a removal from the page saves them first */
  backup: boolean
}

/** install, remove and upgrade scripts of box, listed by the helper: /etc/swizzin is root only */
export const boxScripts = cached(10 * 60_000, async () => {
  const r = await helperJson<{ install?: string[]; remove?: string[]; upgrade?: string[] }>(['scripts'], 5_000)
  // box always has some: an empty list means its folder was not found
  if (!r.install?.length) throw new HelperError('The helper found no script of box')
  return { install: new Set(r.install ?? []), remove: new Set(r.remove ?? []), upgrade: new Set(r.upgrade ?? []) }
})

const versionCache = new Map<string, string | null>()
const noStop = new Set(['nginx', 'swizdash'])

/** Every catalog app for the admin. For another swizzin user (`user`), only the installed apps that run as them, and the perUser pages. */
export async function listApps(user: string | null = null): Promise<AppRow[]> {
  // without the helper's list, the apps still show: only install and remove wait for it
  const [installed, scripts] = await Promise.all([installedIds(), boxScripts().catch(() => null)])
  const apps = catalog.apps
  const states = await statesOf(user ?? '')
  const rows = await Promise.all(
    apps.map(async (app) => {
      const isInstalled = installed.has(app.id)
      const units = isInstalled ? unitsOf(app, states, user) : []
      const hasInstall = scripts ? scripts.install.has(app.id) : !app.requires
      const hasRemove = !!scripts?.remove.has(app.id)
      // the probe answers on a later refresh, the last known version shows meanwhile
      if (isInstalled) {
        void appVersion(app.id).then(
          (v) => void versionCache.set(app.id, v),
          () => undefined,
        )
      }
      let note: string | null = null
      if (app.requires) note = `Comes with ${app.requires.map((id) => byId.get(id)?.name ?? id).join(' and ')}`
      else if (app.core) note = `${app.name} is managed with box over SSH`
      else if (!scripts) note = 'The server could not list the scripts of box: no install or removal from the page for now'
      else if (!isInstalled && app.interactive) note = `The installer asks questions: run box install ${app.id} over SSH`
      else if (isInstalled && app.removeInteractive) note = `Removal asks questions: run box remove ${app.id} over SSH`
      return {
        id: app.id,
        name: app.name,
        category: app.category,
        desc: app.desc,
        installed: isInstalled,
        status: isInstalled ? statusOf(units) : 'none',
        units,
        web: app.web,
        port: isInstalled ? await portOf(app) : null,
        link: isInstalled ? await linkOf(app) : null,
        version: isInstalled ? (versionCache.get(app.id) ?? null) : null,
        canInstall: !!scripts && !isInstalled && hasInstall && !app.interactive && !app.core,
        canRemove: isInstalled && hasRemove && !app.removeInteractive && !app.core,
        canStop: !noStop.has(app.id),
        hasScripts: { install: hasInstall, remove: hasRemove },
        note,
        backup: !!(app.paths?.config || app.paths?.data),
        usedBy: apps.filter((o) => o.requires?.includes(app.id) && installed.has(o.id)).map((o) => o.name),
      } satisfies AppRow
    }),
  )
  if (!user) return rows
  const own = new Set(rows.filter((r) => r.units.length > 0).map((r) => r.id))
  // a perUser page needs the user's own instance of each app it requires that runs one per user (rtorrent-files: none, deluge-files: deluge)
  const mine = (id: string) =>
    !!byId.get(id)?.perUser && (byId.get(id)?.requires ?? []).every((r) => own.has(r) || !byId.get(r)?.units.some((u) => u.endsWith('@')))
  // what the admin alone may see or do is left out
  return rows
    .filter((r) => r.installed && (own.has(r.id) || mine(r.id)))
    .map((r) => ({
      ...r,
      port: null,
      canInstall: false,
      canRemove: false,
      hasScripts: { install: false, remove: false },
      note: null,
      usedBy: [],
      backup: false,
    }))
}

/** after a start or an install: probe again instead of waiting for the caches to expire */
export function forgetVersion(id: string, { reinstalled = false } = {}): void {
  appVersion.forget(id)
  appInfo.forget(id)
  if (reinstalled) versionCache.delete(id)
}

export function allowedUnit(app: CatalogApp, unit: string): boolean {
  return allowedUnitOf(app.units, unit)
}
