// Pure parsers of what the system prints: no I/O here, so the tests can feed them samples.

export interface UnitState {
  unit: string
  user: string | null
  active: string
  sub: string
  enabled: string
}

export type Status = 'running' | 'partial' | 'stopped' | 'failed' | 'none'

/** `systemctl show --property=Id,ActiveState,SubState,UnitFileState,LoadState unit...` */
export function parseSystemctlShow(text: string): Map<string, UnitState> {
  const out = new Map<string, UnitState>()
  for (const block of text.split('\n\n')) {
    const p: Record<string, string> = {}
    for (const l of block.split('\n')) {
      const i = l.indexOf('=')
      if (i > 0) p[l.slice(0, i)] = l.slice(i + 1)
    }
    if (!p.Id || p.LoadState === 'not-found') continue
    const name = p.Id.replace(/\.service$/, '')
    const at = name.indexOf('@')
    out.set(name, { unit: name, user: at >= 0 ? name.slice(at + 1) : null, active: p.ActiveState, sub: p.SubState, enabled: p.UnitFileState })
  }
  return out
}

/** one status for all the units of an app */
export function statusOf(units: UnitState[]): Status {
  if (!units.length) return 'none'
  const running = units.filter((u) => u.active === 'active' || u.active === 'activating' || u.active === 'reloading').length
  if (running === units.length) return 'running'
  if (units.some((u) => u.active === 'failed')) return running ? 'partial' : 'failed'
  return running ? 'partial' : 'stopped'
}

/** a unit of the catalog: `name`, or `name@user` for a per-user template `name@` */
export function allowedUnit(units: string[], unit: string): boolean {
  return units.some((u) => (u.endsWith('@') ? unit.startsWith(u) && /^[a-z_][a-z0-9_.-]*$/.test(unit.slice(u.length)) : unit === u))
}

/** the version in a program's output: the regex's first group, or the first line */
export function firstMatch(text: string, re?: string): string | null {
  if (!re) return text.trim().split('\n')[0]?.trim() || null
  return new RegExp(re, 'm').exec(text)?.[1] ?? null
}

export interface AptPackage {
  name: string
  origin: string
  version: string
  from: string
  security: boolean
}

/** `apt list --upgradable` */
export function parseAptList(text: string): AptPackage[] {
  return text
    .split('\n')
    .map((l) => /^([^/\s]+)\/(\S+)\s+(\S+)\s+\S+\s+\[upgradable from: ([^\]]+)\]/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ name: m[1], origin: m[2], version: m[3], from: m[4], security: /security/.test(m[2]) }))
}

export interface RaidArray {
  name: string
  state: string
  level: string
  mount: string | null
  devices: { name: string; state: 'active' | 'faulty' | 'spare' }[]
  /** disks the array expects; for an inactive one, the disks found: the kernel does not know how many it expects */
  total: number
  up: number
  health: 'healthy' | 'degraded' | 'rebuilding' | 'syncing' | 'inactive'
  progress: { action: string; percent: number; finish: string; speed: string } | null
}

/** `/proc/mdstat`, with `/proc/mounts` for where each array is mounted */
export function parseMdstat(text: string, mounts: string): RaidArray[] {
  const arrays: RaidArray[] = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    // an array that could not be assembled has no level: `md127 : inactive sdb[1](S) sda[0](S)`
    const m = /^(md\w+)\s*:\s*(\w+)\s+(?:\([\w-]+\)\s+)?(?:(raid\d+|linear)\s+)?(.*)$/.exec(lines[i])
    if (!m) continue
    const devices = m[4]
      .split(/\s+/)
      // several marks can follow: (W)(F) is a write-mostly disk that failed
      .map((d) => /^([^\s[]+)\[\d+\]((?:\(\w\))*)/.exec(d))
      .filter((x): x is RegExpExecArray => !!x)
      .map((x) => ({ name: x[1], state: x[2].includes('(F)') ? ('faulty' as const) : x[2].includes('(S)') ? ('spare' as const) : ('active' as const) }))
    // the lines of this array, up to the next blank line
    const block: string[] = []
    for (let j = i + 1; j < lines.length && lines[j].trim(); j++) block.push(lines[j])
    const counts = /\[(\d+)\/(\d+)\]/.exec(block.join('\n'))
    const progress = /(recovery|resync|reshape|check)\s*=\s*([\d.]+)%.*?finish=([\d.]+min).*?speed=(\S+)/.exec(block.join('\n'))
    const inactive = m[2] === 'inactive'
    // an Intel RST (IMSM) or DDF container is inactive by design: its arrays are listed on their own
    if (inactive && /super external:/.test(block.join('\n'))) continue
    const total = counts ? Number(counts[1]) : devices.length
    const up = inactive ? 0 : counts ? Number(counts[2]) : devices.length
    const mount =
      mounts
        .split('\n')
        .find((l) => l.startsWith(`/dev/${m[1]} `))
        ?.split(' ')[1] ?? null
    arrays.push({
      name: m[1],
      state: m[2],
      level: m[3] ?? '',
      mount,
      devices,
      total,
      up,
      health: inactive ? 'inactive' : up < total ? (progress ? 'rebuilding' : 'degraded') : progress ? 'syncing' : 'healthy',
      progress: progress ? { action: progress[1], percent: Number(progress[2]), finish: progress[3], speed: progress[4] } : null,
    })
  }
  return arrays
}

/**
 * The line a job writes when box ends: its exit code, and whether the app's lock file is
 * there. box prints its own errors but often exits 0, so both must agree. null: still running.
 */
export function jobResult(log: string, kind: string): { state: 'success' | 'failed'; exitCode: number } | null {
  const end = /\[swizdash\] exit (\d+) lock ([01])\s*$/.exec(log)
  if (!end) return null
  const exitCode = Number(end[1])
  const locked = end[2] === '1'
  return { state: exitCode === 0 && (kind === 'install' ? locked : !locked) ? 'success' : 'failed', exitCode }
}

export interface SmartDisk {
  device: string
  passed: boolean | null
  /** asleep, and left so: nothing was read this time */
  standby?: boolean
}

/** The disks with, for one that sleeps, what it said when last awake (`last`, kept up to date here): a failing disk still shows as failing. */
export function keepAsleep<T extends SmartDisk>(disks: T[], last: Map<string, T>): T[] {
  return disks.map((d) => {
    if (d.standby) return { ...d, ...last.get(d.device), standby: true }
    // no answer this time says nothing new: a failing disk is the likeliest to miss one
    if (d.passed !== null) last.set(d.device, d)
    return d
  })
}

/** `git ls-remote <url> <ref>`: the commit of that ref, null when the answer has none */
export function parseLsRemote(text: string, ref: string): string | null {
  for (const l of text.split('\n')) {
    const [hash, name] = l.trim().split(/\s+/)
    if (name === ref && /^[0-9a-f]{40,64}$/.test(hash)) return hash
  }
  return null
}

/**
 * -1, 0 or 1 for two versions like `0.1.2`, `v0.1.10` or `0.2.0-rc1` (a pre-release comes before
 * its release), null when one is not a version
 */
export function compareVersions(a: string, b: string): number | null {
  const parse = (v: string) => {
    const m = /^v?(\d+(?:\.\d+)*)(?:-([\w.]+))?$/.exec(v.trim())
    return m ? { n: m[1].split('.').map(Number), pre: m[2] ?? null } : null
  }
  const x = parse(a)
  const y = parse(b)
  if (!x || !y) return null
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) {
    const d = (x.n[i] ?? 0) - (y.n[i] ?? 0)
    if (d) return Math.sign(d)
  }
  if (x.pre === y.pre) return 0
  if (!x.pre) return 1
  if (!y.pre) return -1
  return Math.sign(x.pre.localeCompare(y.pre, 'en', { numeric: true }))
}

/**
 * the version number in a release tag or a version probe: `v5.3.27`, `release_3.37.1`, `5.1.3`, or
 * `2.19.1-16-ga125cf08` from git describe (commits after the release are not a newer release)
 */
export function versionNumber(text: string): string | null {
  return /\d+(?:\.\d+)+/.exec(text)?.[0] ?? null
}

/**
 * the release tag in the address github.com/<repo>/releases/latest redirects to
 * (`https://github.com/Novik/ruTorrent/releases/tag/v5.3.27`); null for a repository without a release, which
 * redirects to its release list
 */
export function releaseTag(location: string | null): string | null {
  const m = location && /\/releases\/tag\/([^/?#]+)$/.exec(location)
  if (!m) return null
  try {
    return decodeURIComponent(m[1])
  } catch {
    return null
  }
}

/** `apt-cache policy <package>` in the C locale: installed and candidate versions, null when none */
export function parseAptPolicy(text: string): { installed: string | null; candidate: string | null } {
  const field = (name: string) => {
    const v = new RegExp(`^\\s*${name}:\\s*(\\S+)`, 'm').exec(text)?.[1]
    return v && v !== '(none)' ? v : null
  }
  return { installed: field('Installed'), candidate: field('Candidate') }
}

/** a kernel CPU list like `0-3,6,8-9` (`/sys/devices/system/cpu/online`) */
export function parseCpuList(text: string): number[] {
  const out: number[] = []
  for (const part of text.trim().split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim())
    if (!m) continue
    for (let i = Number(m[1]); i <= Number(m[2] ?? m[1]); i++) out.push(i)
  }
  return out
}

/**
 * A file of /sys/devices/system/cpu/vulnerabilities. itlb_multihit puts `KVM: ` before its state, or says
 * `Processor vulnerable` on a kernel built without KVM for Intel.
 */
export function cpuVulnerability(text: string): 'not-affected' | 'vulnerable' | 'mitigated' | 'unknown' {
  const t = text.trim().replace(/^KVM: /, '')
  if (/^Not affected/.test(t)) return 'not-affected'
  if (/^(Vulnerable|Processor vulnerable)/.test(t)) return 'vulnerable'
  return /^Mitigation/.test(t) ? 'mitigated' : 'unknown'
}

/**
 * The `microcode` lines of `/proc/cpuinfo`, one entry per distinct value: CPUs that disagree
 * point to a partial update. In a virtual machine (the `hypervisor` flag) the value is made up
 * by the hypervisor (0xffffffff on VMware, often 0x1 on KVM) and the host loads the real one.
 */
export function parseMicrocode(cpuinfo: string): string[] {
  if (/^flags\s*:.*\bhypervisor\b/m.test(cpuinfo)) return []
  const values = new Set<string>()
  for (const m of cpuinfo.matchAll(/^microcode\s*:\s*(\S+)/gm)) values.add(m[1].toLowerCase())
  return [...values]
}

/**
 * CPUs present but not online, and why. Siblings switched off with SMT (nosmt, or
 * /sys/devices/system/cpu/smt/control) and CPUs left down by the maxcpus= boot option are a
 * choice, not a fault: reason says so. (`notsupported` means the CPU has no SMT, so no sibling.)
 */
export function offlineCpus(present: number[], online: number[], smtControl: string, cmdline: string): { offline: number[]; reason: 'smt' | 'maxcpus' | null } {
  const offline = present.filter((n) => !online.includes(n))
  const reason = !offline.length ? null : /^(off|forceoff)$/.test(smtControl.trim()) ? 'smt' : /(^|\s)maxcpus=\d+/.test(cmdline) ? 'maxcpus' : null
  return { offline, reason }
}

export interface ThrottleCpu {
  package: number
  core: number
  coreCount: number | null
  packageCount: number | null
}

/**
 * Thermal throttling events since boot, from each CPU's `thermal_throttle` folder. Threads of
 * one core share a counter, and so do the cores of one package: each is counted once.
 */
export function throttleTotals(cpus: ThrottleCpu[]): { core: number; package: number; throttledCores: number } | null {
  if (!cpus.some((c) => c.coreCount != null || c.packageCount != null)) return null
  const cores = new Map<string, number>()
  const packages = new Map<number, number>()
  for (const c of cpus) {
    if (c.coreCount != null) cores.set(`${c.package}-${c.core}`, c.coreCount)
    if (c.packageCount != null) packages.set(c.package, c.packageCount)
  }
  const sum = (m: Map<unknown, number>) => [...m.values()].reduce((a, b) => a + b, 0)
  return { core: sum(cores), package: sum(packages), throttledCores: [...cores.values()].filter((n) => n > 0).length }
}

/** /proc/<pid>/stat: the short name, the CPU time used (user + system) and the start time, in clock ticks,
 * and the resident memory in pages. The name sits between the first ( and the last ), and may hold spaces
 * and parentheses. */
export function parseProcStat(text: string): { name: string; ticks: number; start: number; rss: number } | null {
  const open = text.indexOf('(')
  const close = text.lastIndexOf(')')
  if (open < 0 || close < open) return null
  // after the name: state is field 3, utime 14, stime 15, starttime 22 and rss 24
  const f = text.slice(close + 2).split(' ')
  const [utime, stime, start, rss] = [f[11], f[12], f[19], f[21]].map(Number)
  if (![utime, stime, start, rss].every(Number.isFinite)) return null
  return { name: text.slice(open + 1, close), ticks: utime + stime, start, rss }
}

/** /etc/passwd: user name by uid */
export function parsePasswd(text: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const l of text.split('\n')) {
    const p = l.split(':')
    if (p.length >= 3 && /^\d+$/.test(p[2])) out.set(Number(p[2]), p[0])
  }
  return out
}

/** A kernel's flavour, what follows its version and ABI number: amd64, cloud-amd64, generic, aws, rpi-v8. */
export function kernelFlavour(release: string): string {
  return release.replace(/^[0-9][0-9.]*(\+[a-z]+[0-9]*)?(-[0-9]+)?-?/, '')
}

/** The newest kernel of a flavour among /boot's file names (vmlinuz-<version>), null when there is none. */
export function newestKernel(names: string[], flavour: string): string | null {
  const versions = names.flatMap((n) => (/^vmlinuz-(.+)$/.test(n) && kernelFlavour(n.slice(8)) === flavour ? [n.slice(8)] : []))
  versions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  return versions.at(-1) ?? null
}
