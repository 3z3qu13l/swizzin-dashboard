import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createServer as createSocket, type AddressInfo } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

const skip = process.platform !== 'linux' && 'needs bash, jq and GNU tools'
const user = userInfo().username
const repo = join(import.meta.dirname, '../..')

const roots: string[] = []
after(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })))

// systemctl keeps its running units as files in $ROOT/units. systemd-run runs a check or a job at once, in the
// foreground, and only notes a delayed command.
const stubs: Record<string, string> = {
  systemctl: `echo "systemctl $*" >> "$ROOT/calls"
case $1 in
  list-units) cd "$ROOT/units" && compgen -G "\${!#}" | sed 's/$/ loaded active running/' ;;
  is-active) [[ -e "$ROOT/units/\${!#}.service" ]] ;;
  start) shift; cd "$ROOT/units" && touch "$@" ;;
  stop) shift; cd "$ROOT/units" && rm "$@" ;;
esac`,
  'systemd-run': `echo "systemd-run $*" >> "$ROOT/calls"
out=/dev/stdout
while [[ $1 == --* ]]; do
  case $1 in
    --on-active=*) exit 0 ;;
    --property=StandardOutput=file:*) out=\${1#*file:} ;;
  esac
  shift
done
[[ $out == /dev/stdout ]] && exec "$@"
"$@" > "$out" 2>&1
exit 0`,
  setpriv: `while [[ $1 != -- ]]; do shift; done; shift; exec "$@"`,
  ss: `echo "LISTEN 0 128 127.0.0.1:1 0.0.0.0:* uid:$(id -u) ino:1"`,
  df: `printf 'Size\\n100000000000\\n'`,
  logger: '',
  pgrep: 'exit 1',
}

/**
 * The real helper, with every folder of the server it names moved under a temporary one and `commands` (bash) found
 * before the system's. `edit` changes its text further.
 */
function sandbox(commands: Record<string, string> = {}, edit = (s: string) => s) {
  const root = mkdtempSync(join(tmpdir(), 'swizdash-helper-'))
  roots.push(root)
  const moved = (s: string) =>
    s.replace(/(?<![\w})*.-])\/(etc|home|install|opt|root|run|usr\/local\/bin\/swizzin|usr\/local\/sbin\/swizdash-helper|var)\b/g, `${root}/$1`)
  const write = (path: string, text: string | Buffer, mode = 0o644) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, { mode })
  }
  const path = 'PATH=/usr/local/sbin:'
  const source = readFileSync(join(repo, 'helper/swizdash-helper'), 'utf8')
  assert.ok(source.includes(path), 'the helper sets its PATH: the stubs must come first in it')
  const helper = 'usr/local/sbin/swizdash-helper'
  write(helper, edit(moved(source)).replace(path, `PATH=${root}/stubs:/usr/local/sbin:`), 0o755)
  write('opt/swizdash/catalog/apps.json', moved(readFileSync(join(repo, 'catalog/apps.json'), 'utf8')))
  for (const [name, text] of Object.entries({ ...stubs, ...commands })) write(`stubs/${name}`, `#!/bin/bash\n${text}\n`, 0o755)
  write('root/.master.info', `${user}:secret\n`)
  write('etc/swizzin/sources/functions/users', `_get_user_list() { echo ${user}; }\n_get_user_password() { echo secret; }\n`)
  for (const d of ['units', 'tmp', 'run', 'install']) mkdirSync(join(root, d))
  const run = (...args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
      execFile(join(root, helper), args, { env: { ...process.env, ROOT: root, TMPDIR: join(root, 'tmp') }, maxBuffer: 1 << 26 }, (err, stdout, stderr) =>
        resolve({ code: err ? Number(err.code) : 0, stdout, stderr }),
      )
    })
  const calls = () => (existsSync(join(root, 'calls')) ? readFileSync(join(root, 'calls'), 'utf8') : '')
  return { root, write, run, calls }
}

test('smart: a failing disk is reported as failing, one without an answer as unknown', { skip }, async () => {
  const h = sandbox({
    lsblk: `printf '/dev/%s disk\\n' good bad nostatus silent; echo '/dev/sr0 rom'`,
    // smartctl exits with a non-zero code for a failing disk
    smartctl: `case \${!#} in
  /dev/good) echo '{"model_name": "A", "smart_status": {"passed": true}, "temperature": {"current": 30}, "power_on_time": {"hours": 0}}' ;;
  /dev/bad) echo '{"model_name": "B", "smart_status": {"passed": false}, "ata_smart_attributes": {"table": [{"id": 5, "raw": {"value": 12}}]}}'; exit 8 ;;
  /dev/nostatus) echo '{"model_name": "C"}' ;;
  *) exit 2 ;;
esac`,
  })
  const r = await h.run('smart')
  const { available, disks } = JSON.parse(r.stdout)
  assert.equal(available, true)
  assert.deepEqual(
    disks.map((d: { device: string; model: string | null; passed: boolean | null }) => [d.device, d.model, d.passed]),
    [
      ['/dev/good', 'A', true],
      ['/dev/bad', 'B', false],
      ['/dev/nostatus', 'C', null],
      ['/dev/silent', null, null],
    ],
  )
  assert.deepEqual([disks[0].temperature, disks[0].power_on_hours, disks[1].reallocated], [30, 0, 12])
})

test('smart: a disk that sleeps is not woken, and is marked asleep', { skip }, async () => {
  const h = sandbox({
    lsblk: `printf '/dev/%s disk\\n' asleep awake`,
    // as smartctl -n standby,3: it leaves with that code, before it reads anything
    smartctl: `[[ " $* " == *' -n standby,3 '* ]] || { echo "$*" >> "$ROOT/woken"; exit 1; }
[[ \${!#} == /dev/asleep ]] && { echo '{"smartctl": {"exit_status": 3}}'; exit 3; }
echo '{"model_name": "A", "smart_status": {"passed": true}}'`,
  })
  const { disks } = JSON.parse((await h.run('smart')).stdout)
  assert.deepEqual(
    disks.map((d: { device: string; passed: boolean | null; standby?: boolean }) => [d.device, d.passed, d.standby]),
    [
      ['/dev/asleep', null, true],
      ['/dev/awake', true, undefined],
    ],
  )
  assert.equal(existsSync(join(h.root, 'woken')), false)
})

const fail2ban = `if [[ $# == 1 ]]; then printf 'Status\\n\`- Jail list:\\tsshd\\n'; else
printf '|  |- Currently failed:\\t3\\n   |- Total banned:\\t7\\n   \`- Banned IP list:\\t192.0.2.1 192.0.2.2\\n'; fi`

// one ban per second from `start`, in Fail2Ban's log format
const bans = (start: number, count: number) =>
  Array.from({ length: count }, (_, i) => {
    const at = new Date(start + i * 1000).toISOString().replace('T', ' ').slice(0, 19)
    return `${at},000 fail2ban.actions        [1]: NOTICE  [sshd] Ban 192.0.2.${i % 250}\n`
  }).join('')

test('fail2ban: over 5000 bans, the newest are kept, whatever the log they are in', { skip }, async () => {
  const h = sandbox({ 'fail2ban-client': fail2ban })
  h.write('units/fail2ban.service', '')
  const start = Math.floor(Date.now() / 1000) * 1000 - 5 * 86400_000
  const at = (ms: number) => new Date(ms).toISOString().slice(0, 19)
  h.write('var/log/fail2ban.log', `${bans(start, 4900)}${at(start)} fail2ban.filter [1]: INFO [sshd] Found 192.0.2.9\n`)
  h.write('var/log/fail2ban.log.1', bans(start - 10_000_000, 1000))
  h.write('var/log/fail2ban.log.2.gz', gzipSync(bans(start - 20_000_000, 1000)))
  let { jails, events, capped } = JSON.parse((await h.run('fail2ban')).stdout)
  assert.equal(capped, true)
  assert.deepEqual(jails, [{ jail: 'sshd', banned: ['192.0.2.1', '192.0.2.2'], total: 7, failed: 3 }])
  let times = events.map((e: { at: string }) => e.at).sort()
  assert.equal(times.length, 5000)
  assert.equal(times[0], at(start - 10_000_000 + 900_000), 'the 100 last of the previous log')
  assert.equal(times.at(-1), at(start + 4_899_000))

  h.write('var/log/fail2ban.log', bans(start, 6000))
  events = JSON.parse((await h.run('fail2ban')).stdout).events
  times = events.map((e: { at: string }) => e.at).sort()
  assert.equal(times.length, 5000)
  assert.equal(times[0], at(start + 1_000_000))
  assert.equal(times.at(-1), at(start + 5_999_000))
})

test('fail2ban: bans older than 30 days are left out, and none at all is an empty list', { skip }, async () => {
  const h = sandbox({ 'fail2ban-client': fail2ban })
  assert.deepEqual(JSON.parse((await h.run('fail2ban')).stdout), { available: false })
  h.write('units/fail2ban.service', '')
  h.write('var/log/fail2ban.log', bans(Date.now() - 40 * 86400_000, 3))
  const none = JSON.parse((await h.run('fail2ban')).stdout)
  assert.deepEqual([none.events, none.capped], [[], false])
})

test('quota: none, under the limit, and over it (marked * by quota)', { skip }, async () => {
  const h = sandbox({ quota: 'cat "$ROOT/quota"' })
  const set = (line: string) => h.write('quota', `Disk quotas for user x (uid 1000):${line}\n`)
  const head = '\n     Filesystem  blocks   quota   limit   grace   files   quota   limit   grace\n'
  set(`${head}      /dev/sda1    2048    4096    4096              10       0       0        `)
  assert.deepEqual(JSON.parse((await h.run('quota')).stdout), { available: false }, 'quota is not installed by swizzin')
  h.write('install/.quota.lock', '')
  assert.deepEqual(JSON.parse((await h.run('quota')).stdout), { available: true, used: 2048 * 1024, limit: 4096 * 1024 })
  set(`${head}      /dev/sda1   5000*    4096    4096   6days      10       0       0        `)
  assert.deepEqual(JSON.parse((await h.run('quota')).stdout), { available: true, used: 5000 * 1024, limit: 4096 * 1024 })
  set(' none')
  assert.deepEqual(JSON.parse((await h.run('quota')).stdout), { available: false })
})

test("a journal longer than Linux's 128 KB argument limit is read, and no line of it is an argument", { skip }, async () => {
  const h = sandbox({
    journalctl: `for i in $(seq 100); do printf 'apikey=SECRET '; head -c 1900 /dev/zero | tr '\\0' x; echo; done`,
    jq: `printf '%s\\n' "$@" >> "$ROOT/arguments"\nPATH=\${PATH#*:} exec jq "$@"`,
  })
  const r = await h.run('journal', 'sonarr')
  assert.equal(r.code, 0, r.stderr)
  const { unit, timedOut, lines } = JSON.parse(r.stdout)
  assert.deepEqual([unit, timedOut, lines.length], ['sonarr', false, 100])
  assert.equal(lines[0].length, 1914)
  assert.doesNotMatch(readFileSync(join(h.root, 'arguments'), 'utf8'), /SECRET/)
})

test('a journal without a line is an empty list', { skip }, async () => {
  assert.deepEqual(JSON.parse((await sandbox({ journalctl: '' }).run('journal', 'sonarr')).stdout).lines, [])
})

test('a service that fails gives the reason of systemd, with another exit code than a refusal', { skip }, async () => {
  const h = sandbox({
    systemctl: `echo 'Warning: The unit file of sonarr.service changed on disk.' >&2; echo 'Job for sonarr.service failed.' >&2; echo 'See "systemctl status sonarr.service".' >&2; exit 1`,
  })
  const failed = await h.run('service', 'start', 'sonarr')
  assert.deepEqual([failed.code, failed.stderr], [1, 'swizdash-helper: Job for sonarr.service failed. (its logs may say why)\n'])
  assert.equal((await h.run('service', 'start', 'ssh')).code, 2)
})

test('the server does not stop while box installs or removes an app', { skip }, async () => {
  const job = sandbox()
  assert.equal((await job.run('power', 'reboot')).code, 0)
  job.write('units/swizdash-job-1-install-sonarr.service', '')
  const box = sandbox({ pgrep: 'exit 0' })
  for (const h of [job, box])
    for (const action of ['reboot', 'poweroff']) {
      const r = await h.run('power', action)
      assert.equal(r.code, 2)
      assert.match(r.stderr, /wait for its end/)
    }
  assert.equal(job.calls().match(/on-active/g)?.length, 1)
  const broken = await sandbox({ 'systemd-run': 'exit 1' }).run('power', 'reboot')
  assert.deepEqual([broken.code, broken.stdout], [1, ''], 'nothing scheduled is no success')
  assert.doesNotMatch(box.calls(), /on-active/)
})

test('an app managed with box only is not backed up, nor stopped for it', { skip }, async () => {
  const h = sandbox()
  h.write('units/nginx.service', '')
  h.write('etc/nginx/nginx.conf', '')
  const r = await h.run('backup', 'nginx')
  assert.equal(r.code, 2)
  assert.match(r.stderr, /managed with box only/)
  assert.doesNotMatch(h.calls(), /systemctl stop/)
})

test('nginx restarts only when its config passes nginx -t', { skip }, async () => {
  const h = sandbox({
    nginx: `[[ -e $ROOT/broken ]] || exit 0
echo '2026/12/23 12:00:00 [emerg] 12#12: unknown directive "oops" in /etc/nginx/apps/x.conf:1' >&2
echo 'nginx: configuration file /etc/nginx/nginx.conf test failed' >&2
exit 1`,
  })
  const restart = /systemd-run .*--on-active=2 \/bin\/systemctl restart nginx\.service/
  h.write('broken', '')
  const refused = await h.run('service', 'restart', 'nginx')
  assert.equal(refused.code, 2)
  assert.equal(
    refused.stderr,
    'swizdash-helper: nginx left as it is, its configuration does not pass nginx -t: unknown directive "oops" in /etc/nginx/apps/x.conf:1\n',
  )
  assert.doesNotMatch(h.calls(), restart)
  // another app does not depend on it
  assert.equal((await h.run('service', 'restart', 'sonarr')).code, 0)
  assert.match(h.calls(), /systemctl restart sonarr\.service/)

  rmSync(join(h.root, 'broken'))
  assert.equal((await h.run('service', 'restart', 'nginx')).code, 0)
  assert.match(h.calls(), restart)
  // without --wait, systemd-run would answer before nginx -t does
  assert.match(h.calls(), /^systemd-run .*--wait .*nginx -t$/m)
})

/**
 * The downloads of the user when `unit` runs, on the port its config file names. `answer` is what the client replies.
 * `commands` overrides the helper's stubs, e.g. `ss`, to drive listens_as.
 */
async function downloads(
  unit: string,
  config: string,
  settings: (port: number) => string,
  answer: (path: string, body: string) => string,
  commands: Record<string, string> = {},
) {
  const server = createServer((req, res) => {
    // Transmission's first answer only gives the session id to send back
    if (req.url === '/transmission/rpc' && !req.headers['x-transmission-session-id']) return res.writeHead(409, { 'X-Transmission-Session-Id': 'abc' }).end()
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      if (req.url === '/api/v2/auth/login') res.setHeader('Set-Cookie', 'SID=abc; HttpOnly')
      // written before the end, without Content-Length: the size is not announced
      res.write(answer(req.url ?? '', body))
      res.end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const h = sandbox(commands)
  h.write(`units/${unit}@${user}.service`, '')
  h.write(`home/${user}/.config/${config}`, settings((server.address() as AddressInfo).port))
  const r = await h.run('downloads')
  server.closeAllConnections()
  server.close()
  return JSON.parse(r.stdout)
}

const transmission = (torrents: string, commands: Record<string, string> = {}) =>
  downloads(
    'transmission',
    'transmission-daemon/settings.json',
    (port) => JSON.stringify({ 'rpc-port': port }),
    (_path, body) => (body.includes('torrent-get') ? torrents : '{"arguments": {"download-dir": "/data"}}'),
    commands,
  )
const torrent = { name: 'x', status: 6, percentDone: 1, sizeWhenDone: 10, uploadRatio: 1, rateDownload: 0, rateUpload: 5, error: 0 }
const answerOf = (list: object[]) => JSON.stringify({ arguments: { torrents: list } })

const qbt = { name: 'x', size: 10, progress: 1, ratio: 1, dlspeed: 0, upspeed: 5 }
const qbittorrent = (torrents: object[]) =>
  downloads(
    'qbittorrent',
    'qBittorrent/qBittorrent.conf',
    (port) => `[Preferences]\nWebUI\\Port=${port}\n`,
    (path) => (path.endsWith('/info') ? JSON.stringify(torrents) : path.endsWith('/defaultSavePath') ? '/data' : 'Ok.'),
  )

const del = { name: 'x', progress: 100, total_wanted: 10, ratio: 1, download_payload_rate: 0, upload_payload_rate: 5 }
const deluge = (torrents: object) =>
  downloads(
    'deluge-web',
    'deluge/web.conf',
    (port) => `{"file": 2}{"port": ${port}}`,
    (_path, body) => JSON.stringify({ result: body.includes('update_ui') ? { torrents } : body.includes('download_location') ? '/data' : true }),
  )

const summary = (rows: { client: string; user: string; folder: string; total: number; up: number; counts: Record<string, number> }[]) =>
  rows.map((r) => [r.client, r.user, r.folder, r.total, r.up, r.counts.seeding, r.counts.downloading])

test('downloads: the torrents of Transmission, qBittorrent and Deluge are summed up', { skip }, async () => {
  assert.deepEqual(summary(await transmission(answerOf([torrent, { ...torrent, status: 4 }]))), [['transmission', user, '/data', 2, 10, 1, 1]])

  const q = await qbittorrent([
    { ...qbt, state: 'stalledUP' },
    { ...qbt, state: 'downloading' },
  ])
  assert.deepEqual(summary(q), [['qbittorrent', user, '/data', 2, 10, 1, 1]])

  const d = await deluge({ a: { ...del, state: 'Seeding' }, b: { ...del, state: 'Downloading' } })
  assert.deepEqual(summary(d), [['deluge', user, '/data', 2, 10, 1, 1]])
})

test('downloads: the torrents of rTorrent are summed up', { skip }, async () => {
  const h = sandbox()
  mkdirSync(join(h.root, `var/run/${user}`), { recursive: true })
  const values = (list: (string | number)[]) =>
    `<array><data>${list.map((v) => `<value>${typeof v === 'number' ? `<i8>${v}</i8>` : v}</value>`).join('')}</data></array>`
  // name, state, complete, is_active, hashing, message, size, completed, ratio, down, up
  const seeding = values(['x', 1, 1, 1, 0, '', 10, 10, 1000, 0, 5])
  const downloading = values(['y', 1, 0, 1, 0, '', 10, 5, 1000, 0, 5])
  const server = createSocket((socket) => {
    socket.once('data', (d) => {
      const value = String(d).includes('directory.default') ? '/data' : `<array><data><value>${seeding}</value><value>${downloading}</value></data></array>`
      socket.end(`Status: 200 OK\r\n\r\n<methodResponse><params><param><value>${value}</value></param></params></methodResponse>`)
    })
  })
  await new Promise<void>((resolve) => server.listen(join(h.root, `var/run/${user}/.rtorrent.sock`), resolve))
  const r = await h.run('downloads')
  server.close()
  assert.deepEqual(summary(JSON.parse(r.stdout)), [['rtorrent', user, '/data', 2, 10, 1, 1]])
})

test('downloads: only the first answer is read', { skip }, async () => {
  assert.equal((await transmission(answerOf([torrent]) + answerOf([]))).length, 1)
})

test('downloads: listens_as reads the uid at ss own field, not anywhere in the line', { skip }, async () => {
  // a socket owned by another account (its sixth field), with the user's uid only in text further on the line,
  // which a local user can influence: the password or key must not be sent there
  const trailing = 'ino:1 sk:1 cgroup:/user.slice/user-0.slice/app-uid:$(id -u).scope'
  assert.deepEqual(await transmission(answerOf([torrent]), { ss: `echo "LISTEN 0 128 127.0.0.1:1 0.0.0.0:* uid:4294967294 ${trailing}"` }), [])
  // the real owner, in that field, is still accepted
  assert.equal((await transmission(answerOf([torrent]), { ss: `echo "LISTEN 0 128 127.0.0.1:1 0.0.0.0:* uid:$(id -u) ${trailing}"` })).length, 1)
})

test('downloads: a list over 32 MB, or one that takes too much memory, gives nothing and not a wrong count', { skip }, async () => {
  const name = 'x'.repeat(33 << 20)
  assert.deepEqual(await transmission(answerOf([torrent, { ...torrent, name }])), [])
  assert.deepEqual(await qbittorrent([{ ...qbt, state: 'uploading', name }]), [])
  assert.deepEqual(await deluge({ a: { ...del, state: 'Seeding', name } }), [])
  // 12 MB that jq would hold in 1.7 GB
  assert.deepEqual(await transmission(answerOf([torrent]).replace('{"name"', `{"pad": [${'{},'.repeat(4 << 20)}{}], "name"`)), [])
})

test('downloads: values of the wrong type count for nothing, and do not grow the answer', { skip }, async () => {
  // jq repeats a text multiplied by a number: 60 MB
  const text = await transmission(answerOf([{ ...torrent, sizeWhenDone: 'x'.repeat(1000), percentDone: 60_000 }]))
  assert.deepEqual([text[0].total, text[0].size, text[0].done], [1, 0, 0])
  let nested: unknown[] = []
  for (let i = 0; i < 200; i++) nested = [nested]
  const names = await transmission(
    answerOf([
      { ...torrent, name: nested },
      { ...torrent, name: 'y'.repeat(5000) },
    ]),
  )
  assert.deepEqual(
    names[0].items.map((i: { name: string }) => i.name.length),
    [0, 300],
  )
})

/** Runs a removal of Sonarr, running, with settings to save. `box` is what box does. */
async function removal(box: string, commands: Record<string, string> = {}, edit?: (s: string) => string) {
  const h = sandbox(commands, edit)
  h.write('units/sonarr.service', '')
  h.write('install/.sonarr.lock', '')
  h.write('usr/local/bin/swizzin/remove/sonarr.sh', '')
  h.write(
    'usr/local/bin/swizzin/box',
    `#!/bin/bash\necho "box, sonarr $([[ -e $ROOT/units/sonarr.service ]] && echo running || echo stopped)"\n${box}\n`,
    0o755,
  )
  h.write(`home/${user}/.config/Sonarr/config.xml`, '<Config></Config>')
  const r = await h.run('job', 'remove', 'sonarr')
  assert.equal(r.code, 0, r.stderr)
  const log = readFileSync(join(h.root, `var/log/swizdash/jobs/${r.stdout.trim()}.log`), 'utf8')
  return { ...h, log, running: existsSync(join(h.root, 'units/sonarr.service')), backups: readdirSync(join(h.root, 'var/backups/swizdash')) }
}

test('a removal that fails starts the app again', { skip }, async () => {
  const r = await removal('exit 1')
  assert.match(r.log, /box, sonarr stopped\n/)
  assert.match(r.log, /\[swizdash\] exit 1 lock 1\n$/)
  assert.equal(r.running, true)
  assert.equal(r.backups.length, 1)
})

test('a removal that succeeds starts nothing', { skip }, async () => {
  const r = await removal('rm "$ROOT/install/.sonarr.lock"')
  assert.match(r.log, /\[swizdash\] exit 0 lock 0\n$/)
  assert.equal(r.running, false)
  assert.doesNotMatch(r.calls(), /^systemctl start/m)
})

test('a backup stopped by its time limit removes nothing, leaves no archive and starts the app again', { skip }, async () => {
  const r = await removal('echo "never reached"', { tar: 'echo half; sleep 30' }, (s) => {
    assert.ok(s.includes('timeout 30m '))
    return s.replace('timeout 30m ', 'timeout 3 ')
  })
  assert.doesNotMatch(r.log, /box, sonarr/)
  assert.match(r.log, /the backup of sonarr was stopped before its end/)
  assert.match(r.log, /\[swizdash\] exit 1 lock 1\n$/)
  assert.equal(r.running, true)
  assert.deepEqual(r.backups, [])
})

test('box is stopped after 6 hours, even when it ignores the signal, and the page is told so', { skip }, async () => {
  const r = await removal('trap "" TERM\nwhile :; do sleep 0.2; done', {}, (s) => {
    for (const limit of ['--kill-after=1m 6h ', 'SECONDS >= 21600', 'RuntimeMaxSec=6h40min']) assert.ok(s.includes(limit), limit)
    return s.replace('--kill-after=1m 6h ', '--kill-after=1 2 ').replace('SECONDS >= 21600', 'SECONDS >= 2')
  })
  assert.match(r.log, /\[swizdash\] exit 124 lock 1\n$/)
  assert.equal(r.running, true)
})

test('a backup archive is capped at 2 GB', { skip }, async () => {
  const r = await removal('exit 1', { gzip: 'ulimit -f > "$ROOT/limit"; cat' })
  assert.equal(Number(readFileSync(join(r.root, 'limit'), 'utf8')) * 1024, 2 * 1024 ** 3)
})
