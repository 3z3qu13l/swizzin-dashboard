import { config } from './config.ts'
import { run } from './util.ts'

export class HelperError extends Error {
  /** the helper said no (its exit code 2), as opposed to a command that failed or did not answer in time */
  refused: boolean
  constructor(message: string, refused = false) {
    super(message)
    this.refused = refused
  }
}

/** Runs the root helper through sudo, see helper/swizdash-helper. */
export async function helper(args: string[], timeoutMs = 30_000): Promise<string> {
  const start = performance.now()
  const r = await run('sudo', ['-n', config.helper, ...args], timeoutMs)
  if (!r.ok) {
    // sudo-rs may print warnings about other sudoers files before the helper's own message
    const own = r.stderr.split('\n').findLast((l) => l.startsWith('swizdash-helper:'))
    if (own) throw new HelperError(own.replace(/^swizdash-helper:\s*/, ''), r.code === 2)
    // root's process cannot be stopped from here: it goes on
    if (performance.now() - start >= timeoutMs) throw new HelperError(`No answer after ${Math.round(timeoutMs / 1000)} s: it may still be running`)
    throw new HelperError(`The helper failed (exit code ${r.code})`)
  }
  return r.stdout
}

export async function helperJson<T>(args: string[], timeoutMs?: number): Promise<T> {
  const out = await helper(args, timeoutMs)
  try {
    return JSON.parse(out) as T
  } catch {
    throw new HelperError(`The helper gave no readable answer to ${args[0]}`)
  }
}
