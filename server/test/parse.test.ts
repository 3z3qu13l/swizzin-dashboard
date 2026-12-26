import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  allowedUnit,
  cpuVulnerability,
  firstMatch,
  jobResult,
  keepAsleep,
  parseAptList,
  parseAptPolicy,
  kernelFlavour,
  newestKernel,
  parseMdstat,
  parsePasswd,
  parseProcStat,
  parseSystemctlShow,
  releaseTag,
  statusOf,
  versionNumber,
  type UnitState,
} from '../src/parse.ts'

test('systemctl show: one state per unit, users of templates, unknown units dropped', () => {
  const text = [
    'Id=rtorrent@bob.service\nLoadState=loaded\nActiveState=active\nSubState=running\nUnitFileState=enabled',
    'Id=sonarr.service\nLoadState=loaded\nActiveState=failed\nSubState=failed\nUnitFileState=enabled',
    'Id=ghost.service\nLoadState=not-found\nActiveState=inactive\nSubState=dead\nUnitFileState=',
  ].join('\n\n')
  const m = parseSystemctlShow(text)
  assert.deepEqual([...m.keys()], ['rtorrent@bob', 'sonarr'])
  assert.deepEqual(m.get('rtorrent@bob'), { unit: 'rtorrent@bob', user: 'bob', active: 'active', sub: 'running', enabled: 'enabled' })
  assert.equal(m.get('sonarr')?.user, null)
})

const unit = (active: string): UnitState => ({ unit: 'u', user: null, active, sub: '', enabled: 'enabled' })

test('status of an app from its units', () => {
  assert.equal(statusOf([]), 'none')
  assert.equal(statusOf([unit('active'), unit('activating')]), 'running')
  assert.equal(statusOf([unit('active'), unit('inactive')]), 'partial')
  assert.equal(statusOf([unit('active'), unit('failed')]), 'partial')
  assert.equal(statusOf([unit('failed'), unit('inactive')]), 'failed')
  assert.equal(statusOf([unit('inactive')]), 'stopped')
})

test('only catalog units, and templates for plain user names', () => {
  const units = ['sonarr', 'rtorrent@']
  assert.equal(allowedUnit(units, 'sonarr'), true)
  assert.equal(allowedUnit(units, 'rtorrent@bob'), true)
  assert.equal(allowedUnit(units, 'rtorrent@'), false)
  assert.equal(allowedUnit(units, 'rtorrent@../root'), false)
  assert.equal(allowedUnit(units, 'rtorrent@Bob'), false)
  assert.equal(allowedUnit(units, 'sonarr2'), false)
  assert.equal(allowedUnit(units, 'ssh'), false)
})

test('versions found in program output', () => {
  const re = 'version ([0-9]+(?:\\.[0-9]+)*)'
  assert.equal(firstMatch("Rakshasa's BitTorrent client version 0.16.28.", re), '0.16.28')
  assert.equal(firstMatch('no version here', re), null)
  assert.equal(firstMatch('  2.8.0\nmore', undefined), '2.8.0')
  assert.equal(firstMatch('', undefined), null)
})

test('apt list --upgradable', () => {
  const text = [
    'Listing...',
    'firefox-esr/stable-security 153.8.0esr-1~deb13u1 amd64 [upgradable from: 153.7.0esr-1~deb13u1]',
    'nginx/trixie-updates 1.26.4-1 amd64 [upgradable from: 1.26.3-1]',
    'garbage line',
  ].join('\n')
  assert.deepEqual(parseAptList(text), [
    { name: 'firefox-esr', origin: 'stable-security', version: '153.8.0esr-1~deb13u1', from: '153.7.0esr-1~deb13u1', security: true },
    { name: 'nginx', origin: 'trixie-updates', version: '1.26.4-1', from: '1.26.3-1', security: false },
  ])
})

test('mdstat: healthy, rebuilding and faulty arrays', () => {
  const mdstat = `Personalities : [raid1] [raid6] [raid5] [raid4]
md1 : active raid5 sdd2[3] sdc2[4] sdb2[1] sda2[0]
      5860270080 blocks super 1.2 level 5, 512k chunk, algorithm 2 [4/3] [UUU_]
      [=========>...........]  recovery = 47.7% (930978516/1953423360) finish=51.3min speed=174235K/sec
      bitmap: 2/15 pages [8KB], 65536KB chunk

md0 : active raid1 sdb1[1] sda1[0](F)
      1953382400 blocks super 1.2 [2/1] [_U]

md2 : active raid1 sdf1[1] sde1[0]
      976630464 blocks super 1.2 [2/2] [UU]

unused devices: <none>
`
  const arrays = parseMdstat(mdstat, '/dev/md1 /home ext4 rw 0 0\n/dev/md0 /boot ext4 rw 0 0\n')
  assert.equal(arrays.length, 3)
  const [md1, md0, md2] = arrays
  assert.equal(md1.health, 'rebuilding')
  assert.equal(md1.mount, '/home')
  assert.deepEqual([md1.total, md1.up], [4, 3])
  assert.deepEqual(md1.progress, { action: 'recovery', percent: 47.7, finish: '51.3min', speed: '174235K/sec' })
  assert.equal(md0.health, 'degraded')
  assert.equal(md0.devices.find((d) => d.name === 'sda1')?.state, 'faulty')
  assert.equal(md2.health, 'healthy')
  assert.equal(md2.mount, null)
})

test('mdstat: an array that could not be assembled, read-only ones, and an IMSM container', () => {
  const mdstat = `Personalities : [raid1]
md127 : inactive sdb[1](S) sda[0](S)
      3906766824 blocks super 1.2

md0 : active (auto-read-only) raid1 sdd1[1] sdc1[0]
      976630464 blocks super 1.2 [2/2] [UU]

md1 : active (read-only) raid1 sdf1[1] sde1[0]
      976630464 blocks super 1.2 [2/2] [UU]

md126 : active raid1 sdh[1] sdg[0]
      976759808 blocks super external:/md125/0 [2/2] [UU]

md125 : inactive sdh[1](S) sdg[0](S)
      5288 blocks super external:imsm

unused devices: <none>
`
  const arrays = parseMdstat(mdstat, '')
  assert.deepEqual(
    arrays.map((a) => a.name),
    ['md127', 'md0', 'md1', 'md126'],
  )
  const [md127, md0, md1] = arrays
  assert.equal(md127.health, 'inactive')
  assert.equal(md127.level, '')
  assert.deepEqual([md127.total, md127.up], [2, 0])
  assert.equal(md0.health, 'healthy')
  assert.equal(md0.level, 'raid1')
  assert.equal(md1.health, 'healthy')
})

test('mdstat: a disk with several marks, and names with a dash', () => {
  const [md0, md1] = parseMdstat(
    'md0 : active raid1 sdb1[1](W)(F) sda1[0]\n      1000 blocks [2/1] [U_]\n\nmd1 : active raid0 dm-1[1] dm-0[0]\n      1000 blocks super 1.2 512k chunks\n',
    '',
  )
  assert.deepEqual(md0.devices, [
    { name: 'sdb1', state: 'faulty' },
    { name: 'sda1', state: 'active' },
  ])
  assert.deepEqual([md1.devices.map((d) => d.name), md1.total, md1.up], [['dm-1', 'dm-0'], 2, 2])
})

test('SMART: a disk that sleeps keeps what it said when awake, a failure too', () => {
  const last = new Map()
  const disk = (device: string, passed: boolean | null, temperature: number | null) => ({ device, passed, temperature })
  const asleep = (device: string) => ({ ...disk(device, null, null), standby: true })
  assert.deepEqual(keepAsleep([disk('/dev/sda', false, 40), asleep('/dev/sdb')], last), [disk('/dev/sda', false, 40), asleep('/dev/sdb')])
  assert.deepEqual(keepAsleep([asleep('/dev/sda'), disk('/dev/sdb', true, 30)], last), [
    { ...disk('/dev/sda', false, 40), standby: true },
    disk('/dev/sdb', true, 30),
  ])
  // no answer once, then asleep: what it said before still stands
  assert.deepEqual(keepAsleep([disk('/dev/sda', null, null)], last), [disk('/dev/sda', null, null)])
  assert.equal(keepAsleep([asleep('/dev/sda')], last)[0].passed, false)
  // awake again: its new values, no longer marked
  assert.deepEqual(keepAsleep([disk('/dev/sda', true, 35)], last), [disk('/dev/sda', true, 35)])
})

test('job result: exit code and lock file must agree', () => {
  assert.equal(jobResult('Installing...\n', 'install'), null)
  assert.deepEqual(jobResult('...\n[swizdash] exit 0 lock 1\n', 'install'), { state: 'success', exitCode: 0 })
  // box printed an error but exited 0: no lock file, so it failed
  assert.deepEqual(jobResult('[swizdash] exit 0 lock 0\n', 'install'), { state: 'failed', exitCode: 0 })
  assert.deepEqual(jobResult('[swizdash] exit 0 lock 0', 'remove'), { state: 'success', exitCode: 0 })
  assert.deepEqual(jobResult('[swizdash] exit 1 lock 1\n', 'install'), { state: 'failed', exitCode: 1 })
})

test('version numbers from release tags and probes', () => {
  assert.equal(versionNumber('v5.3.27'), '5.3.27')
  assert.equal(versionNumber('release_3.37.1'), '3.37.1')
  assert.equal(versionNumber('5.1.3'), '5.1.3')
  assert.equal(versionNumber('2.19.1-16-ga125cf08'), '2.19.1')
  assert.equal(versionNumber('nightly'), null)
})

test('apt-cache policy: installed and candidate, (none) as null', () => {
  const text = 'jellyfin-server:\n  Installed: 10.11.2+deb13u1\n  Candidate: 10.11.3+deb13u1\n  Version table:\n *** 10.11.2+deb13u1 100\n'
  assert.deepEqual(parseAptPolicy(text), { installed: '10.11.2+deb13u1', candidate: '10.11.3+deb13u1' })
  assert.deepEqual(parseAptPolicy('znc:\n  Installed: (none)\n  Candidate: 1.10.1-1\n'), { installed: null, candidate: '1.10.1-1' })
  assert.deepEqual(parseAptPolicy(''), { installed: null, candidate: null })
})

test('release tag from the redirect of releases/latest', () => {
  assert.equal(releaseTag('https://github.com/Novik/ruTorrent/releases/tag/v5.3.27'), 'v5.3.27')
  assert.equal(releaseTag('https://github.com/SickGear/SickGear/releases/tag/release_3.37.1'), 'release_3.37.1')
  assert.equal(releaseTag('https://github.com/a/b/releases/tag/v1.0%2Bbuild'), 'v1.0+build')
  assert.equal(releaseTag('https://github.com/a/b/releases/tag/foo%2Fv1'), 'foo/v1')
  assert.equal(releaseTag('/a/b/releases/tag/v1.2.0'), 'v1.2.0')
  // no release yet: GitHub sends the release list
  assert.equal(releaseTag('https://github.com/a/b/releases'), null)
  assert.equal(releaseTag(null), null)
})

test('parseProcStat reads a name with spaces and parentheses, and the CPU ticks', () => {
  const line = '1234 (Web Content (x)) S 1 1234 1234 0 -1 4194560 100 0 0 0 250 75 0 0 20 0 30 0 5000 1000 200 18446744073709551615'
  assert.deepEqual(parseProcStat(line), { name: 'Web Content (x)', ticks: 325, start: 5000, rss: 200 })
  assert.equal(parseProcStat('garbage'), null)
})

test('CPU vulnerabilities: the forms the kernel writes', () => {
  const forms: Record<ReturnType<typeof cpuVulnerability>, string[]> = {
    'not-affected': ['Not affected\n'],
    vulnerable: [
      'Vulnerable\n',
      'Vulnerable: Clear CPU buffers attempted, no microcode; SMT vulnerable\n',
      'Vulnerable: eIBRS with unprivileged eBPF\n',
      'KVM: Vulnerable\n',
      'Processor vulnerable\n',
    ],
    mitigated: [
      'Mitigation: Clear CPU buffers; SMT vulnerable\n',
      'Mitigation: PTE Inversion; VMX: vulnerable\n',
      'Mitigation: Vulnerable, KVM: Not affected\n',
      'KVM: Mitigation: VMX disabled\n',
      'KVM: Mitigation: Split huge pages\n',
    ],
    unknown: ['Unknown: No mitigations\n', 'Unknown: Dependent on hypervisor status\n', 'Unknown (XEN PV detected, hypervisor mitigation required)\n', ''],
  }
  for (const [state, texts] of Object.entries(forms)) for (const t of texts) assert.equal(cpuVulnerability(t), state, t)
})

test('parsePasswd maps uids to names', () => {
  const m = parsePasswd('root:x:0:0:root:/root:/bin/bash\nalice:x:1001:1001::/home/alice:/bin/bash\nbroken\n')
  assert.equal(m.get(0), 'root')
  assert.equal(m.get(1001), 'alice')
  assert.equal(m.size, 2)
})

test('newestKernel picks the highest version of the running flavour', () => {
  const boot = ['config-6.12.9+deb13-amd64', 'vmlinuz-6.12.9+deb13-amd64', 'vmlinuz-6.12.118+deb13-amd64', 'vmlinuz-6.12.200+deb13-cloud-amd64']
  assert.equal(newestKernel(boot, 'amd64'), '6.12.118+deb13-amd64')
  assert.equal(newestKernel(['vmlinuz-6.8.0-1015-aws', 'vmlinuz-6.8.0-49-generic'], kernelFlavour('6.8.0-49-generic')), '6.8.0-49-generic')
  assert.equal(newestKernel(['grub', 'efi'], 'amd64'), null)
})

test('kernelFlavour drops the version and ABI number', () => {
  assert.equal(kernelFlavour('6.12.118+deb13-amd64'), 'amd64')
  assert.equal(kernelFlavour('6.12.118+deb13-cloud-amd64'), 'cloud-amd64')
  assert.equal(kernelFlavour('7.0.0-44-generic'), 'generic')
  assert.equal(kernelFlavour('6.8.0-1015-aws'), 'aws')
  assert.equal(kernelFlavour('6.12.25+rpt-rpi-v8'), 'rpi-v8')
  assert.equal(kernelFlavour('6.1.0-28-amd64'), 'amd64')
})
