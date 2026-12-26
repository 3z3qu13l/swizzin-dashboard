import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Fail2ban, Hardware, RaidArray, Sensor, Smart, Summary } from '@/lib/api'
import { SystemDashboard } from '@/pages/SystemDashboard'
import { app, job, meta, page, Refusal } from './page'

const live = {
  at: Date.now(),
  cpu: 12,
  iowait: 1,
  load: [0.1, 0.2, 0.3] as [number, number, number],
  mem: { total: 100, used: 50, available: 50, cached: 10, percent: 50 },
  swap: { total: 0, used: 0, percent: 0 },
  net: { iface: 'eth0', rx: 0, tx: 0 },
  uptime: 3600,
}
const summary: Summary = {
  live,
  cpu: { model: 'A processor', cores: 4, threads: 8, temp: null, freq: null },
  disks: [
    { mount: '/', fstype: 'ext4', device: '/dev/sda1', total: 100, used: 40, free: 60, percent: 40 },
    { mount: '/home/themaster/data', fstype: 'zfs', device: 'rpool/USERDATA/themaster_ab12', total: 100, used: 40, free: 60, percent: 40 },
    { mount: '/srv', fstype: 'ext4', device: '/dev/mapper/the--host--vg-srv', total: 100, used: 40, free: 60, percent: 40 },
    { mount: '/mnt/themaster', fstype: 'zfs', device: 'the-host/data', total: 100, used: 40, free: 60, percent: 40 },
  ],
  os: { os: 'Debian', codename: null, kernel: '6.12', arch: 'x64', hostname: 'the-host', node: 'v26', nginx: null, sqlite: null, swizzin: null },
  master: 'themaster',
  reboot: { required: false, packages: [], kernel: null },
  raid: [],
  memoryErrors: 0,
}
const hardware = (sensors: Sensor[] = [], arrays: RaidArray[] = []): Hardware => ({
  platform: { virtualization: 'none', vendor: null, product: null, board: null, bios: null, biosDate: null, governor: null, vulnerabilities: [] },
  sensors,
  raid: { available: arrays.length > 0, arrays },
  health: { cpus: null, throttle: null, microcode: [], ecc: null },
})
const disk = (device: string, change: Partial<Smart['disks'][number]> = {}): Smart['disks'][number] => ({
  device,
  model: null,
  passed: true,
  temperature: null,
  power_on_hours: null,
  reallocated: null,
  type: null,
  ...change,
})

function show(change: Record<string, unknown> = {}, tab: 'activity' | 'health' = 'health') {
  const routes: Record<string, unknown> = {
    'GET /api/meta': { ...meta('themaster', true), boot: 1_000_000 },
    'GET /api/summary': summary,
    'GET /api/live': live,
    'GET /api/bandwidth': { available: false },
    'GET /api/processes': { cpu: [], memory: [], hidden: false },
    'GET /api/history?range=1h': { range: '1h', bucket: 1, points: [] },
    'GET /api/history/stats': { raw: 1, rollup: 1, bytes: 1 },
    'GET /api/system/hardware': hardware(),
    'GET /api/system/smart': { available: true, disks: [] },
    'GET /api/system/fail2ban': { available: false },
    'GET /api/jobs': [],
    'GET /api/apps': { apps: [app('sonarr', 'Sonarr', [], { units: [{ unit: 'x', user: 'themaster', active: 'active', sub: '', enabled: '' }] })] },
    ...change,
  }
  return { ...page(<SystemDashboard />, routes, tab === 'health' ? '/system?tab=health' : '/system'), routes }
}

// ---------- restart and shut down ----------

const power = 'POST /api/system/power'
const openPower = async (item: string) => {
  fireEvent.keyDown(await screen.findByRole('button', { name: 'Power' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: item }))
  return screen.findByRole('dialog')
}
const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })

test.each([
  ['Restart the server', 'reboot', 'poweroff'],
  ['Shut down the server', 'poweroff', 'reboot'],
])('%s waits for its own word', async (item, word, other) => {
  const { asked } = show({ [power]: { ok: true } }, 'activity')
  const dialog = await openPower(item)
  const go = within(dialog).getByRole<HTMLButtonElement>('button', { name: item })
  for (const text of ['', other, word.slice(1)]) {
    type(text)
    expect(go.disabled).toBe(true)
  }
  type(word)
  fireEvent.click(go)
  await waitFor(() => expect(asked(power)).toEqual([{ action: word, confirm: word }]))
})

test('a restart says when the server is back, not when swizdash alone answers', async () => {
  const { asked, routes, refresh } = show({ [power]: { ok: true } }, 'activity')
  const dialog = await openPower('Restart the server')
  type('reboot')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restart the server' }))
  expect(await within(dialog).findByText(/restarts in a few seconds/)).toBeTruthy()
  // still the same boot, whose time the server counts again at each request: it has not gone down yet
  routes['GET /api/meta'] = { ...meta('themaster', true), boot: 1_000_900 }
  await act(refresh)
  expect(within(dialog).queryByText('The server is back up.')).toBeNull()
  let boot = 2_000_000
  Object.defineProperty(routes, 'GET /api/meta', { get: () => ({ ...meta('themaster', true), boot: boot++ }) })
  await act(refresh)
  expect(await within(dialog).findByText('The server is back up.')).toBeTruthy()
  // everything is read again once, not in a loop
  const reads = asked('GET /api/summary').length
  await act(() => new Promise((r) => setTimeout(r, 300)))
  expect(asked('GET /api/summary').length - reads).toBeLessThan(3)
})

test('a restart asked during a job is warned about, and the refusal of the server shows', async () => {
  show({ 'GET /api/jobs': [job('running', '')], [power]: new Refusal(409, 'box is installing an app') }, 'activity')
  const dialog = await openPower('Restart the server')
  expect(await within(dialog).findByText(/box is installing Sonarr/)).toBeTruthy()
  type('reboot')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Restart the server' }))
  expect(await within(dialog).findByText('box is installing an app')).toBeTruthy()
  expect(within(dialog).queryByText(/restarts in a few seconds/)).toBeNull()
})

test('a word typed for one action is gone when the other opens', async () => {
  show({}, 'activity')
  await openPower('Restart the server')
  type('reboot')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await openPower('Shut down the server')
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('')
})

// ---------- history and diagnostics ----------

test('the history is only cleared once confirmed', async () => {
  const clear = 'POST /api/history/clear'
  const { asked } = show({ [clear]: { ok: true } })
  fireEvent.click(await screen.findByRole('button', { name: 'Clear history' }))
  const dialog = await screen.findByRole('dialog')
  await act(async () => {})
  expect(asked(clear)).toEqual([])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear history' }))
  await waitFor(() => expect(asked(clear)).toHaveLength(1))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

const clipboard = vi.fn(async (_text: string) => {})
beforeEach(() => {
  clipboard.mockReset()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: clipboard } })
})

test('the diagnostics leave out the names of the server and its accounts: they are pasted in public', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Copy diagnostics' }))
  expect(await screen.findByText('Copied')).toBeTruthy()
  const text = clipboard.mock.calls[0][0]
  expect(text).toContain('A processor')
  expect(text).toContain('/home/<user>/data')
  expect(JSON.parse(text).apps).toEqual([{ id: 'sonarr', status: 'running', version: '1.0' }])
  expect(text).not.toMatch(/themaster|the-+host/)
})

test('browsers that take the text later get the same diagnostics', async () => {
  const items: Record<string, Promise<Blob>>[] = []
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(item: Record<string, Promise<Blob>>) {
        items.push(item)
      }
    },
  )
  Object.assign(navigator.clipboard, { write: async () => void (await items[0]['text/plain']) })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Copy diagnostics' }))
  expect(await screen.findByText('Copied')).toBeTruthy()
  const blob = await items[0]['text/plain']
  const text = await new Promise((done) => {
    const reader = new FileReader()
    reader.onload = () => done(reader.result)
    reader.readAsText(blob)
  })
  expect(text).toContain('A processor')
})

test('a diagnostic that cannot be read is not said to be copied', async () => {
  const { routes } = show()
  const copy = await screen.findByRole('button', { name: 'Copy diagnostics' })
  routes['GET /api/summary'] = new Refusal(500, 'broken')
  fireEvent.click(copy)
  expect(await screen.findByText('Copy failed')).toBeTruthy()
  expect(clipboard).not.toHaveBeenCalled()
})

// ---------- disks ----------

const smartCells = async () => {
  await screen.findByText('/dev/sda')
  return [...document.querySelectorAll('tbody tr')].map((r) => r.children[1].textContent)
}

test('SMART: failing, unknown and asleep are never "passed"', async () => {
  show({
    'GET /api/system/smart': {
      available: true,
      disks: [
        disk('/dev/sda'),
        disk('/dev/sdb', { passed: false }),
        disk('/dev/sdc', { passed: null }),
        disk('/dev/sdd', { passed: null, standby: true }),
        disk('/dev/sde', { passed: false, standby: true }),
      ],
    },
  })
  expect(await smartCells()).toEqual(['passed', 'failing', 'unknown', 'asleep', 'failingasleep, last known values'])
})

test('SMART: the reallocated sectors show, as the home page warns about them', async () => {
  show({ 'GET /api/system/smart': { available: true, disks: [disk('/dev/sda', { reallocated: 12 })] } })
  const row = (await screen.findByText('/dev/sda')).closest('tr')!
  expect(row.lastElementChild?.textContent).toBe('12')
})

test('disk health tells what could not be read from a server without disks', async () => {
  show({ 'GET /api/system/smart': new Refusal(409, 'no answer') })
  expect(await screen.findByText('SMART: no answer')).toBeTruthy()
  expect(screen.queryByText('No disk health data')).toBeNull()
})

test('hardware that could not be read is an error, not a server without disks', async () => {
  show({ 'GET /api/system/hardware': new Refusal(409, 'no answer') })
  expect(await screen.findByText('Hardware: no answer')).toBeTruthy()
  expect(screen.queryByText('No disk health data')).toBeNull()
})

test('a RAID array shows its state and which disk failed', async () => {
  const array: RaidArray = {
    name: 'md0',
    state: 'active',
    level: 'raid1',
    mount: null,
    devices: [
      { name: 'sda1', state: 'active' },
      { name: 'sdb1', state: 'faulty' },
    ],
    total: 2,
    up: 1,
    health: 'degraded',
    progress: null,
  }
  show({ 'GET /api/system/hardware': hardware([], [array]) })
  expect(await screen.findByText('degraded')).toBeTruthy()
  expect(screen.getByText('1 of 2 disks up')).toBeTruthy()
  expect(screen.getByText(/sdb1/).textContent).toBe('sdb1 faulty')
})

test('an array that did not start says so, and SMART that is not installed too', async () => {
  const array: RaidArray = { name: 'md0', state: 'inactive', level: '', mount: null, devices: [], total: 2, up: 0, health: 'inactive', progress: null }
  show({ 'GET /api/system/hardware': hardware([], [array]), 'GET /api/system/smart': { available: false, disks: [] } })
  expect(await screen.findByText('Not started, 2 disks found')).toBeTruthy()
  expect(await screen.findByText(/Install smartmontools/)).toBeTruthy()
})

// ---------- processor and memory ----------

const healthOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent
const healthRows = () => ['CPU cores', 'Thermal throttling', 'ECC memory errors'].map(healthOf)
const withHealth = (health: Hardware['health'], vulnerable = false): Hardware => {
  const h = hardware()
  const vulnerabilities = vulnerable ? [{ name: 'meltdown', state: 'vulnerable' }] : []
  return { ...h, platform: { ...h.platform, vulnerabilities }, health }
}

test('what the machine does not report is not "none" nor "never"', async () => {
  show()
  await screen.findByText('ECC memory errors')
  expect(healthRows()).toEqual(Array(3).fill('Not available on this machine'))
})

test('a faulty processor or memory never shows as healthy', async () => {
  show({
    'GET /api/system/hardware': withHealth(
      {
        cpus: { online: 3, present: 4, offline: [3], reason: null },
        throttle: { core: 5, package: 2, throttledCores: 1 },
        microcode: [],
        ecc: { controllers: 1, corrected: 7, uncorrected: 1 },
      },
      true,
    ),
  })
  await screen.findByText('ECC memory errors')
  expect(healthRows()).toEqual(['3 online, 1 offCPU 3', '5 core, 2 package events1 core slowed down to cool off', '1 uncorrected, 7 corrected'])
  expect(screen.getByText('1 vulnerable')).toBeTruthy()
  expect(screen.getByText('meltdown')).toBeTruthy()
})

test('a healthy processor and memory say so', async () => {
  const health = { cpus: { online: 4, present: 4, offline: [], reason: null }, throttle: { core: 0, package: 0, throttledCores: 0 }, microcode: [] }
  show({ 'GET /api/system/hardware': withHealth({ ...health, ecc: { controllers: 1, corrected: 0, uncorrected: 0 } }) })
  await screen.findByText('ECC memory errors')
  expect(healthRows()).toEqual(['all 4 online', 'never', 'none'])
})

test('a reboot that waits is announced, with what asked for it', async () => {
  show({ 'GET /api/summary': { ...summary, reboot: { required: true, packages: ['libc6'], kernel: null } } })
  expect(await screen.findByText(/A reboot is pending: libc6 asked for it/)).toBeTruthy()
})

// ---------- sensors ----------

test('the hottest sensors come first, and the others are counted', async () => {
  const sensors = Array.from({ length: 10 }, (_, i): Sensor => ({ id: `s${i}`, chip: 'nvme', label: 'Composite', kind: 'temp', value: 30 + i }))
  show({ 'GET /api/system/hardware': hardware(sensors) })
  await screen.findByText('39°C')
  expect(screen.getAllByText(/°C$/).map((e) => e.textContent)).toEqual([39, 38, 37, 36, 35, 34, 33, 32].map((n) => `${n}°C`))
  expect(screen.getByText('2 cooler not shown')).toBeTruthy()
})

// ---------- Fail2Ban ----------

/** `days` ago, at noon: far from midnight on both sides */
const noon = (days: number) => {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() - days)
  return d.getTime()
}
const fail2ban = (events: Fail2ban['events'], capped = false): Fail2ban => ({
  available: true,
  jails: [{ jail: 'sshd', banned: ['192.0.2.1'], total: 9, failed: 0 }],
  events,
  capped,
})
const figure = async (label: string) => (await screen.findByText(label)).previousElementSibling?.textContent
const bars = () => {
  const charts = [...document.querySelectorAll('[data-chart]')].map((c) => JSON.parse(c.getAttribute('data-chart')!))
  return charts.find((c) => c.series[0].name === 'Bans').series[0].data as number[]
}

test('Fail2Ban: the figures count the bans of the chart, today and the 6 days before', async () => {
  // the last minute of the 7th day before is less than 7 times 24 hours ago, but on no day of the chart
  const tooOld = noon(7) + 12 * 3600_000 - 60_000
  const at = [noon(0), noon(0), noon(3), noon(6), tooOld, noon(20)]
  show({ 'GET /api/system/fail2ban': fail2ban(at.map((t, i) => ({ at: Math.min(t, Date.now()), jail: 'sshd', ip: `192.0.2.${i % 2}` }))) })
  expect(await figure('Bans in 7 days')).toBe('4')
  expect(await figure('Addresses in 7 days')).toBe('2')
  // the heading of the list has the same words
  expect(screen.getAllByText('Blocked right now')[0].previousElementSibling?.textContent).toBe('1')
  expect(bars()).toEqual([1, 0, 0, 1, 0, 0, 2])
  expect(screen.queryByText(/newest bans are counted/)).toBeNull()
})

test('Fail2Ban: a week cut short says so, one that is whole does not', async () => {
  const event = (days: number) => ({ at: Math.min(noon(days), Date.now()), jail: 'sshd', ip: '192.0.2.1' })
  const { routes, refresh } = show({ 'GET /api/system/fail2ban': fail2ban([event(1), event(0)], true) })
  expect(await figure('Bans in 7 days')).toBe('2+')
  expect(screen.getByText(/Only the 2 newest bans are counted/)).toBeTruthy()
  // the oldest one kept is older than the week: none of the week is missing
  routes['GET /api/system/fail2ban'] = fail2ban([event(9), event(1)], true)
  await act(refresh)
  await waitFor(async () => expect(await figure('Bans in 7 days')).toBe('1'))
})

test('Fail2Ban that could not be read is not "not running"', async () => {
  show({ 'GET /api/system/fail2ban': new Refusal(409, 'no answer from fail2ban') })
  expect(await screen.findByText('no answer from fail2ban')).toBeTruthy()
  expect(screen.queryByText('Fail2Ban is not running')).toBeNull()
})

// ---------- errors ----------

test('what could not be read on Activity shows its error', async () => {
  show({ 'GET /api/summary': new Refusal(409, 'no summary'), 'GET /api/processes': new Refusal(409, 'no processes') }, 'activity')
  expect(await screen.findByText('no summary')).toBeTruthy()
  expect(await screen.findByText('no processes')).toBeTruthy()
})

test('a history that could not be cleared says so, and its window stays', async () => {
  show({ 'POST /api/history/clear': new Refusal(409, 'read only') })
  fireEvent.click(await screen.findByRole('button', { name: 'Clear history' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear history' }))
  expect(await within(dialog).findByText('read only')).toBeTruthy()
})
