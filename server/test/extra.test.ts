import { after, mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'swizdash-extra-'))
after(() => rmSync(dir, { recursive: true, force: true }))
process.env.SWIZDASH_ROOT = fileURLToPath(new URL('../..', import.meta.url))
process.env.SWIZDASH_JOBS = dir
const { readJob } = await import('../src/extra.ts')

/** Every program the server runs answers with `answer` instead, until the test ends. */
function programs(t: TestContext, answer: (file: string) => { failed?: boolean; stdout: string }) {
  const execFile = mock.method(childProcess, 'execFile', ((
    file: string,
    _args: string[],
    _options: object,
    done: (e: Error | null, out: string, err: string) => void,
  ) => {
    setImmediate(() => {
      const r = answer(file)
      done(r.failed ? new Error('failed') : null, r.stdout, '')
    })
    return new EventEmitter()
  }) as unknown as typeof childProcess.execFile)
  syncBuiltinESMExports()
  t.after(() => {
    execFile.mock.restore()
    syncBuiltinESMExports()
  })
  return execFile.mock
}

function job(id: string, log: string) {
  writeFileSync(join(dir, `${id}.job`), 'install sonarr\n')
  writeFileSync(join(dir, `${id}.log`), log)
}

test('a job that ends between the reading of its log and of its unit keeps its own result', async (t) => {
  job('1-install-sonarr', 'Installing\n')
  programs(t, () => {
    writeFileSync(join(dir, '1-install-sonarr.log'), 'Installing\nDone\n[swizdash] exit 0 lock 1\n')
    return { failed: true, stdout: 'inactive\n' }
  })
  const j = await readJob('1-install-sonarr', true)
  assert.equal(j?.state, 'success')
  assert.equal(j?.exitCode, 0)
  assert.match(j?.log ?? '', /Done/)
})

test('a job without a result failed once its unit is gone, and runs while systemctl does not say so', async (t) => {
  job('2-install-sonarr', 'Installing\n')
  let unit = 'active\n'
  programs(t, () => ({ failed: unit !== 'active\n', stdout: unit }))
  assert.equal((await readJob('2-install-sonarr'))?.state, 'running')
  unit = ''
  assert.equal((await readJob('2-install-sonarr'))?.state, 'running', 'systemctl gave no answer')
  unit = 'inactive\n'
  assert.equal((await readJob('2-install-sonarr'))?.state, 'failed')
})
