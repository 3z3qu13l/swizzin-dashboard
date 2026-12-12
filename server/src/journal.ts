// One line per privileged action and per refused request. Under systemd, stdout goes to
// the journal: `journalctl -u swizdash` shows them. Callers pass named fields only, never
// a request body or header, so no token, password or API key can end up in a line.

export type Fields = Record<string, string | number | undefined>

/** `swizdash: <event> key=value ...`, values cut short and quoted when needed, control characters dropped. */
export function line(event: string, fields: Fields = {}): string {
  const parts = [`swizdash: ${event}`]
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue
    parts.push(`${k}=${value(String(v))}`)
  }
  return parts.join(' ')
}

function value(v: string): string {
  // a forged path or app name must not start a new journal line or pass for another field
  const clean = v.replace(/\p{Cc}/gu, '').slice(0, 120)
  if (clean && !/[\s"=]/.test(clean)) return clean
  return JSON.stringify(clean)
}

type Window = { start: number; count: number; dropped: number }

/** Lets `limit` lines through per key and per window of `windowMs`, and counts the others. */
export function rateLimit(limit: number, windowMs: number) {
  const windows = new Map<string, Window>()
  return {
    take(key: string, now = Date.now()): boolean {
      const w = windows.get(key)
      if (!w || now - w.start >= windowMs) {
        windows.set(key, { start: now, count: 1, dropped: w?.dropped ?? 0 })
        return true
      }
      if (w.count < limit) {
        w.count++
        return true
      }
      w.dropped++
      return false
    },
    /** The lines dropped for key since the last drain. */
    dropped(key: string): number {
      return windows.get(key)?.dropped ?? 0
    },
    /** Same as dropped, and starts counting again from zero. */
    drain(key: string): number {
      const w = windows.get(key)
      if (!w) return 0
      const n = w.dropped
      w.dropped = 0
      return n
    },
  }
}

export function action(name: string, fields: Fields): void {
  console.log(line('action', { action: name, ...fields }))
}

/** What a refusal is counted under: a few fixed kinds, so a flood cannot grow the limiter. */
export type RefusalKind = 'token' | 'user' | 'role' | 'cross-site' | 'request' | 'helper'

const refusalWindowMs = 60_000
const refusals = rateLimit(5, refusalWindowMs)

/** At most 5 lines a minute per kind; past that, one line says how many were left out. */
export function refused(kind: RefusalKind, fields: Fields): void {
  if (refusals.take(kind)) {
    console.log(line('refused', { kind, ...fields }))
    return
  }
  // the first line dropped schedules the count, the next ones only add to it
  if (refusals.dropped(kind) !== 1) return
  setTimeout(() => {
    const n = refusals.drain(kind)
    if (n) console.log(line('refused', { kind, dropped: n }))
  }, refusalWindowMs).unref()
}
