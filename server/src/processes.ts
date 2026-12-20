// The processes using the most CPU and memory, read from /proc. Only the short name and the account
// are shown, never the command line: arguments can hold passwords.

import { readdir, readFile, stat } from 'node:fs/promises'
import { cpus } from 'node:os'
import { parsePasswd, parseProcStat } from './parse.ts'
import { config } from './config.ts'
import { cached, readText, run } from './util.ts'

export interface Proc {
  pid: number
  name: string
  user: string
  /** share of the whole machine, like the CPU tile: 100 is every thread busy */
  cpu: number
  /** resident memory, bytes */
  rss: number
}

// the kernel's USER_HZ, 100 on every Linux the dashboard runs on
const TICKS = 100
// 0 when getconf failed: asked again a minute later rather than kept
const pageSize = cached(
  (v: number) => (v ? Infinity : 60_000),
  async () => Number((await run('getconf', ['PAGESIZE'])).stdout.trim()) || 0,
)
const passwd = cached(10 * 60_000, async () => parsePasswd((await readText(config.passwd)) ?? ''))

interface Raw {
  name: string
  ticks: number
  start: number
  rss: number
  uid: number
}

async function snapshot(): Promise<Map<number, Raw>> {
  const page = (await pageSize()) || 4096
  const out = new Map<number, Raw>()
  const pids = (await readdir('/proc')).filter((d) => /^\d+$/.test(d))
  await Promise.all(
    pids.map(async (p) => {
      try {
        const [st, s] = await Promise.all([readFile(`/proc/${p}/stat`, 'utf8'), stat(`/proc/${p}`)])
        const parsed = parseProcStat(st)
        if (!parsed) return
        out.set(Number(p), { ...parsed, rss: parsed.rss * page, uid: s.uid })
      } catch {
        // the process ended while it was read
      }
    }),
  )
  return out
}

let previous: { at: number; procs: Map<number, Raw> } | null = null

async function compute(): Promise<{ cpu: Proc[]; memory: Proc[]; hidden: boolean }> {
  // CPU use is a difference between two readings: the last call's, or one taken a second ago
  if (!previous || performance.now() - previous.at > 30_000) {
    previous = { at: performance.now(), procs: await snapshot() }
    await new Promise((r) => setTimeout(r, 1000))
  }
  const now = { at: performance.now(), procs: await snapshot() }
  const seconds = (now.at - previous.at) / 1000
  const threads = cpus().length || 1
  const users = await passwd()
  const rows: Proc[] = []
  for (const [pid, r] of now.procs) {
    const before = previous.procs.get(pid)
    // the same process, not a new one that got its pid
    const used = before && before.start === r.start ? Math.max(0, r.ticks - before.ticks) : 0
    rows.push({
      pid,
      name: r.name,
      user: users.get(r.uid) ?? String(r.uid),
      cpu: Math.round((used / TICKS / seconds / threads) * 1000) / 10,
      rss: r.rss,
    })
  }
  previous = now
  const top = (by: (p: Proc) => number) =>
    rows
      .filter((p) => by(p) > 0)
      .sort((a, b) => by(b) - by(a) || a.pid - b.pid)
      .slice(0, 5)
  // hidepid on /proc shows swizdash its own processes only
  const hidden = /^proc \/proc proc \S*hidepid=(?!(0|off)\b)/m.test((await readText('/proc/mounts')) ?? '')
  return { cpu: top((p) => p.cpu), memory: top((p) => p.rss), hidden }
}

// several open pages share one reading
export const topProcesses = cached(3000, compute)
