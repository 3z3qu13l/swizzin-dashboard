import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { AppUpdate, SoftwareUpdate, Updates } from '@/lib/api'
import { UpdatesPage } from '@/pages/Updates'
import { app, meta, page, Refusal } from './page'

const now = Date.now()
const software = (change: Partial<SoftwareUpdate> = {}): SoftwareUpdate => ({
  name: 'swizdash',
  installed: '1.0.0',
  available: '1.0.0',
  branch: null,
  state: 'current',
  checkedAt: now,
  command: 'box update && box upgrade swizdash',
  ...change,
})
const update = (id: string, change: Partial<AppUpdate> = {}): AppUpdate => ({
  id,
  name: id,
  source: 'github',
  installed: '1.0',
  available: '1.0',
  state: 'current',
  checkedAt: now,
  command: `box upgrade ${id}`,
  ...change,
})
const packages = (...names: string[]): Updates['packages'] =>
  names.map((name) => ({ name, origin: 'stable', version: '2.0', from: '1.0', security: name.startsWith('open') }))

const show = (change: { software?: unknown; packages?: unknown; apps?: unknown }) =>
  page(<UpdatesPage />, {
    'GET /api/meta': meta('admin', true),
    'GET /api/apps': { apps: [app('sonarr', 'Sonarr')] },
    'GET /api/updates/software': change.software ?? [],
    'GET /api/updates': change.packages ?? { checkedAt: now, packages: [] },
    'GET /api/updates/apps': change.apps ?? [],
  })
const card = async (title: string) => (await screen.findByRole('heading', { name: title })).closest('section')!

test('the packages that wait show, with how many are for security', async () => {
  show({ packages: { checkedAt: now, packages: packages('openssl', 'nginx') } })
  const c = await card('System packages')
  expect(await within(c).findByText('2 pending, 1 security')).toBeTruthy()
  expect([...c.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['opensslsecurity2.0', 'nginx2.0'])
})

test('"up to date" is only for lists that were read', async () => {
  show({})
  expect(await screen.findByText('Every system package is up to date')).toBeTruthy()
})

test('apt that fails, or has no lists, is never "up to date"', async () => {
  show({ packages: new Refusal(409, 'apt could not list the updates') })
  expect(await screen.findByText('apt could not list the updates')).toBeTruthy()
  expect(screen.queryByText(/Every system package/)).toBeNull()
  cleanup()
  show({ packages: { checkedAt: null, packages: [] } })
  expect(await screen.findByText('apt has no package lists yet')).toBeTruthy()
  expect(screen.queryByText(/Every system package/)).toBeNull()
})

test('swizzin and swizdash: each state has its own words, and an update its command', async () => {
  show({
    software: [
      software({ name: 'swizzin', installed: 'abc1234 2026-01-01', available: 'def5678', branch: 'master', state: 'update', command: 'box update' }),
      software({ available: '1.1.0', state: 'update' }),
    ],
  })
  const c = await card('swizzin and swizdash')
  expect(await within(c).findByText('newer commit on master')).toBeTruthy()
  expect(within(c).getByText('1.1.0 available')).toBeTruthy()
  expect([...c.querySelectorAll('code')].map((e) => e.textContent)).toEqual(['box update', 'box update && box upgrade swizdash'])
})

test.each<[string, Partial<SoftwareUpdate>]>([
  ['up to date', {}],
  ['could not check', { state: 'unknown', available: null, checkedAt: null }],
  ['managed manually', { state: 'manual', available: null, checkedAt: null }],
  ['could not read the installed version', { installed: null, state: 'unknown' }],
])('swizdash "%s"', async (words, change) => {
  show({ software: [software(change)] })
  const c = await card('swizzin and swizdash')
  expect(await within(c).findByText(words)).toBeTruthy()
  if (words !== 'up to date') expect(within(c).queryByText('up to date')).toBeNull()
})

const apps = [
  update('sonarr', { available: '1.1', state: 'update' }),
  update('radarr'),
  update('lidarr', { available: null, state: 'unknown', checkedAt: null }),
  update('ffmpeg', { available: '2.0', state: 'update', command: null }),
]
const listed = (c: Element) => [...c.querySelectorAll('li p.font-semibold')].map((p) => p.textContent)

test('the apps to update come first, with the command to run, or the reason there is none', async () => {
  show({ apps })
  await screen.findByText('sonarr')
  const c = screen.getByText('sonarr').closest('section')!
  expect(listed(c)).toEqual(['ffmpeg', 'sonarr'])
  expect(within(c).getByText('box upgrade sonarr')).toBeTruthy()
  expect(within(c).getByText(/box has no upgrade for this app/)).toBeTruthy()
  fireEvent.click(within(c).getByRole('button', { name: 'All 4' }))
  expect(listed(c)).toEqual(['ffmpeg', 'lidarr', 'radarr', 'sonarr'])
  fireEvent.click(within(c).getByRole('button', { name: 'Could not check 1' }))
  expect(listed(c)).toEqual(['lidarr'])
})

test('nothing to update still says what could not be checked', async () => {
  show({ apps: [update('radarr'), update('lidarr', { available: null, state: 'unknown' })] })
  expect(await screen.findByText('Every app that can be checked is up to date')).toBeTruthy()
  expect(screen.getByText('1 could not be checked.')).toBeTruthy()
})

test('a failed check of the apps is an error, not "up to date"', async () => {
  show({ apps: new Refusal(409, 'No answer') })
  expect(await screen.findByText('No answer')).toBeTruthy()
  expect(screen.queryByText(/up to date/i)?.textContent).toBe('Every system package is up to date')
})

test('Refresh reads the three checks again', async () => {
  const { asked } = show({ apps })
  await screen.findByText('sonarr')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  for (const route of ['software', 'apps'].map((r) => `GET /api/updates/${r}`).concat('GET /api/updates'))
    await waitFor(() => expect(asked(route)).toHaveLength(2))
})

test('an update shows both versions, and its button copies the command', async () => {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  show({ apps })
  const row = (await screen.findByText('sonarr')).closest('li')!
  expect(row.textContent).toContain('installed 1.0 → 1.1')
  fireEvent.click(within(row).getByRole('button', { name: 'Copy the command to update sonarr' }))
  expect(writeText).toHaveBeenCalledWith('box upgrade sonarr')
})

test('a failed check of swizzin and swizdash says so', async () => {
  show({ software: new Refusal(500, 'broken') })
  expect(await screen.findByText('Could not check.')).toBeTruthy()
})
