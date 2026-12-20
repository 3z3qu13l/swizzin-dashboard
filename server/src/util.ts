import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'

export interface RunResult {
  ok: boolean
  code: number
  stdout: string
  stderr: string
}

/** Runs a program without a shell. Never throws, and always answers soon after timeoutMs. */
export function run(file: string, args: string[], timeoutMs = 10_000, env: Record<string, string> = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    let grace: NodeJS.Timeout | undefined
    let done = false
    const finish = (r: RunResult) => {
      clearTimeout(grace)
      clearTimeout(deadline)
      if (done) return
      done = true
      resolve(r)
    }
    const child = execFile(
      file,
      args,
      { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, LC_ALL: 'C', ...env } },
      (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : 1) : 0
        finish({ ok: !err, code, stdout: String(stdout), stderr: String(stderr) })
      },
    )
    const stopReading = () => {
      child.stdout?.destroy()
      child.stderr?.destroy()
    }
    // execFile answers once stdout and stderr are closed: a grandchild that holds them (smartctl
    // stuck on a disk) would keep it waiting. Stop reading shortly after the child exits.
    child.once('exit', () => {
      grace = setTimeout(stopReading, 3_000)
    })
    // last resort, when the child itself ignores the timeout's SIGTERM
    const deadline = setTimeout(() => {
      child.kill('SIGKILL')
      stopReading()
      finish({ ok: false, code: 1, stdout: '', stderr: `${file} did not end in time` })
    }, timeoutMs + 2_000)
  })
}

export const swizzinDir = '/etc/swizzin'
/** git on swizzin's checkout. --git-dir as box does: git never climbs to a repository above it (etckeeper's /etc). */
export const swizzinGit = (args: string[]) => run('git', ['-c', `safe.directory=${swizzinDir}`, `--git-dir=${swizzinDir}/.git`, ...args])

/** Runs a shell command line from the root-owned catalog (version probes only). */
export function sh(cmd: string, timeoutMs = 10_000): Promise<RunResult> {
  return run('/bin/sh', ['-c', cmd], timeoutMs)
}

export async function readText(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

/**
 * Caches an async value for ttlMs after it arrives. Callers share the computation in
 * progress, so a slow one (the root helper) never runs twice at the same time.
 * ttlMs can depend on the value, to keep a failed check for less time than a good one.
 */
export function cached<T>(ttlMs: number | ((v: T) => number), fn: () => Promise<T>): () => Promise<T> {
  let at = 0
  let life = 0
  let value: Promise<T> | null = null
  let running = false
  return () => {
    if (!value || (!running && Date.now() - at > life)) {
      running = true
      value = fn().then(
        (v) => {
          at = Date.now()
          life = typeof ttlMs === 'number' ? ttlMs : ttlMs(v)
          running = false
          return v
        },
        (e) => {
          at = 0
          running = false
          value = null
          throw e
        },
      )
    }
    return value
  }
}

/** One cache per key; `forget(key)` drops a value that is known to be stale. */
export function keyed<T>(
  ttlMs: number | ((v: T) => number),
  fn: (key: string) => Promise<T>,
): ((key: string) => Promise<T>) & { forget: (key: string) => void } {
  const map = new Map<string, () => Promise<T>>()
  const get = (key: string) => {
    let f = map.get(key)
    if (!f) {
      f = cached(ttlMs, () => fn(key))
      map.set(key, f)
    }
    return f()
  }
  return Object.assign(get, { forget: (key: string) => void map.delete(key) })
}

/** Whether the server is a container: systemd, its PID 1, writes the container's type to /run/systemd/container. */
export const inContainer = cached(3600_000, async () => (await readText('/run/systemd/container')) !== null)
