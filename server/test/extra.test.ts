import { after, mock, test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = mkdtempSync(join(tmpdir(), 'swizdash-extra-'))
after(() => rmSync(dir, { recursive: true, force: true }))
mkdirSync(join(dir, 'lists'))
process.env.SWIZDASH_ROOT = fileURLToPath(new URL('../..', import.meta.url))
process.env.SWIZDASH_JOBS = dir
process.env.SWIZDASH_APT_LISTS = join(dir, 'lists')
const { appUpdate, aptPolicy, readJob, updates } = await import('../src/extra.ts')
const { helper, HelperError } = await import('../src/helper.ts')
const { boxScripts, catalogApp } = await import('../src/apps.ts')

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

test('a failed apt is no empty list and is tried again after 5 minutes; the date is the one of the lists', async (t) => {
  let failed = true
  const calls = programs(t, () => ({ failed, stdout: failed ? '' : 'nginx/stable 1.2 amd64 [upgradable from: 1.1]\n' }))
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  assert.equal(await updates(), null)
  assert.equal(await updates(), null)
  assert.equal(calls.callCount(), 1, 'a failure does not start apt again at once')

  // apt keeps the repository's date as the mtime, only the ctime says when it was checked
  const before = performance.timeOrigin + performance.now()
  const release = join(dir, 'lists', 'deb.example_dists_stable_InRelease')
  writeFileSync(release, '')
  utimesSync(release, 1000, 1000)
  failed = false
  t.mock.timers.tick(5 * 60_000 + 1)
  const u = await updates()
  assert.equal(u?.packages.length, 1)
  assert.ok(Math.abs((u?.checkedAt ?? 0) - before) < 60_000, `${u?.checkedAt} is not the time the lists were checked`)
  await updates()
  assert.equal(calls.callCount(), 2)
})

test('a failed apt-cache leaves an app unchecked, not checked just now', async (t) => {
  let failed = true
  programs(t, (file) => (file === 'dpkg' ? { failed: true, stdout: '' } : { failed, stdout: failed ? '' : 'nginx:\n  Installed: 1.1\n  Candidate: 1.1\n' }))
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  assert.equal(await aptPolicy('nginx'), null)
  failed = false
  t.mock.timers.tick(5 * 60_000 + 1)
  assert.equal((await aptPolicy('nginx'))?.installed, '1.1')
})

test("without apt's lists, an app from apt is not said to be up to date", async (t) => {
  const release = join(dir, 'lists', 'deb.example_dists_stable_InRelease')
  // apt then gives the installed version as the newest
  programs(t, (file) => (file === 'dpkg' ? { failed: true, stdout: '' } : { stdout: 'x:\n  Installed: 1.1\n  Candidate: 1.1\n' }))
  const state = async (dpkg: string) => (await appUpdate({ id: 'x', name: 'X', version: { dpkg } } as Parameters<typeof appUpdate>[0], new Set()))?.state
  rmSync(release, { force: true })
  assert.equal(await state('without-lists'), 'unknown')
  writeFileSync(release, '')
  assert.equal(await state('with-lists'), 'current')
})

test('the command for an app from apt updates its one package, or the ones the catalog names', async (t) => {
  programs(t, (file) => (file === 'dpkg' ? { stdout: '' } : { stdout: 'x:\n  Installed: 1.1\n  Candidate: 1.2\n' }))
  const command = async (id: string) => (await appUpdate(catalogApp(id)!, new Set()))?.command
  assert.equal(await command('nginx'), 'apt-get install --only-upgrade nginx')
  // its server alone would leave its web interface on the former version
  assert.equal(await command('jellyfin'), "apt-get install --only-upgrade 'jellyfin*'")
})

test('a helper that does not answer in time may still be running, one that fails at once has failed', async (t) => {
  programs(t, () => ({ failed: true, stdout: '' }))
  await assert.rejects(helper(['x'], 60_000), (e) => e instanceof HelperError && !e.refused && /exit code 1/.test(e.message))
  // the limit is over by the time the program answers
  await assert.rejects(helper(['x'], 0), /No answer after 0 s: it may still be running/)
})

test('an empty list of box scripts is a failure, not a server without any', async (t) => {
  let stdout = '{"install": [], "remove": [], "upgrade": []}'
  programs(t, () => ({ stdout }))
  await assert.rejects(boxScripts(), /no script of box/)
  stdout = '{"install": ["sonarr"], "remove": [], "upgrade": []}'
  assert.equal((await boxScripts()).install.has('sonarr'), true)
})
