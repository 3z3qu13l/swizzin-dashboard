import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Download, TorrentStatus } from '@/lib/api'
import { Downloads } from '@/pages/Downloads'
import { meta, page, Refusal } from './page'

type Torrent = Download['items'][number]
const torrent = (name: string, status: TorrentStatus, change: Partial<Torrent> = {}): Torrent => ({ name, status, progress: 1, size: 100, ratio: 1, ...change })
const client = (name: Download['client'], user: string, items: Torrent[], change: Partial<Download> = {}): Download => {
  const counts = { downloading: 0, seeding: 0, queued: 0, checking: 0, stopped: 0, error: 0 }
  for (const i of items) counts[i.status]++
  return {
    client: name,
    user,
    folder: null,
    down: 0,
    up: 0,
    total: items.length,
    active: counts.downloading,
    counts,
    size: 0,
    done: 0,
    truncated: false,
    items,
    ...change,
  }
}
const two = [
  client('rtorrent', 'admin', [torrent('Debian', 'seeding', { ratio: 2, size: 10 }), torrent('Fedora', 'error', { ratio: 0.5, size: 30 })]),
  client('deluge', 'other', [torrent('Arch', 'seeding', { ratio: 10, size: 20 })]),
]

const show = (list: unknown, address = '/downloads', who = meta('admin', true)) => {
  const routes: Record<string, unknown> = { 'GET /api/meta': who, 'GET /api/downloads': list, 'GET /api/bandwidth': { available: false } }
  return { ...page(<Downloads />, routes, address), routes }
}
const names = () => [...document.querySelectorAll('tbody p')].map((p) => p.textContent)
const button = (name: RegExp) => screen.getByRole('button', { name })
const count = (name: string) => button(new RegExp(`^${name}`)).querySelector('p')?.textContent

test('the torrents of every client and user show, with their counts', async () => {
  show(two)
  await screen.findByText('Debian')
  expect(names()).toEqual(['Debian', 'Fedora', 'Arch'])
  expect([count('Seeding'), count('Errors'), count('Downloading')]).toEqual(['2', '1', '0'])
  expect(screen.getByText(/every user/)).toBeTruthy()
})

test('another user reads that these are their own', async () => {
  show([client('rtorrent', 'other', [torrent('Debian', 'seeding')])], '/downloads', meta('other', false))
  await screen.findByText('Debian')
  expect(screen.getByText(/Your torrent clients/)).toBeTruthy()
  expect(screen.queryByText(/every user/)).toBeNull()
})

test('a status and a client filter the list, and the counts follow the client', async () => {
  show(two)
  await screen.findByText('Debian')
  fireEvent.click(button(/^Seeding/))
  expect(names()).toEqual(['Debian', 'Arch'])
  fireEvent.click(button(/^Deluge/))
  expect(names()).toEqual(['Arch'])
  expect([count('Seeding'), count('Errors')]).toEqual(['1', '0'])
  // a second click on a filter takes it off
  fireEvent.click(button(/^Seeding/))
  fireEvent.click(button(/^Deluge/))
  expect(names()).toEqual(['Debian', 'Fedora', 'Arch'])
})

test('the filters of the address apply when the page opens, and Show all takes them off with the search', async () => {
  show(two, '/downloads?status=seeding&client=rtorrent:admin')
  await screen.findByText('Debian')
  expect(names()).toEqual(['Debian'])
  fireEvent.change(screen.getByLabelText('Find a torrent'), { target: { value: 'nothing' } })
  expect(screen.getByText('No torrent matches')).toBeTruthy()
  fireEvent.click(button(/Show all/))
  expect(names()).toEqual(['Debian', 'Fedora', 'Arch'])
})

test.each(['status=constructor', 'client=transmission:admin'])('%s in the address, which nothing has, filters nothing', async (query) => {
  show(two, `/downloads?${query}`)
  await screen.findByText('Debian')
  expect(names()).toHaveLength(3)
})

test('the search ignores case, and a column sorts by its value, the largest first', async () => {
  show(two)
  await screen.findByText('Debian')
  fireEvent.click(button(/^Ratio/))
  expect(names()).toEqual(['Arch', 'Debian', 'Fedora'])
  fireEvent.click(button(/^Ratio/))
  expect(names()).toEqual(['Fedora', 'Debian', 'Arch'])
  fireEvent.click(button(/^Size/))
  expect(names()).toEqual(['Fedora', 'Arch', 'Debian'])
  fireEvent.click(button(/^Name/))
  expect(names()).toEqual(['Arch', 'Debian', 'Fedora'])
  fireEvent.change(screen.getByLabelText('Find a torrent'), { target: { value: 'DEB' } })
  expect(names()).toEqual(['Debian'])
})

const many = (n: number) => [
  client(
    'rtorrent',
    'admin',
    Array.from({ length: n }, (_, i) => torrent(`Torrent ${i + 1}`, 'seeding')),
  ),
]

test('a search made on the second page starts at its first results', async () => {
  show(many(45))
  await screen.findByText('Torrent 1')
  expect(names()).toHaveLength(20)
  fireEvent.click(button(/^Next/))
  expect(names()[0]).toBe('Torrent 21')
  fireEvent.change(screen.getByLabelText('Find a torrent'), { target: { value: 'torrent' } })
  expect(names()[0]).toBe('Torrent 1')
})

test('a list that shrinks never leaves the reader on a page past its end', async () => {
  const { routes, refresh } = show(many(45))
  await screen.findByText('Torrent 1')
  fireEvent.click(button(/^Next/))
  fireEvent.click(button(/^Next/))
  expect(names()).toHaveLength(5)
  routes['GET /api/downloads'] = many(3)
  await act(refresh)
  await waitFor(() => expect(names()).toEqual(['Torrent 1', 'Torrent 2', 'Torrent 3']))
})

test('no client, an empty one and a list cut short each say so', async () => {
  const { routes, refresh } = show([])
  expect(await screen.findAllByText(/No torrent client is running, or none answered/)).toHaveLength(2)
  routes['GET /api/downloads'] = [client('rtorrent', 'admin', [])]
  await act(refresh)
  expect(await screen.findByText('No torrent in this client')).toBeTruthy()
  routes['GET /api/downloads'] = [client('rtorrent', 'admin', [torrent('Debian', 'seeding')], { truncated: true })]
  await act(refresh)
  expect(await screen.findByText(/only its first 1000 torrents/)).toBeTruthy()
  // the one looked for may be past them
  fireEvent.click(button(/^Stopped/))
  expect(screen.getByText('No torrent matches')).toBeTruthy()
  expect(screen.getByText(/only its first 1000 torrents/)).toBeTruthy()
})

test('an error shows, over the last list when there is one, and never as an empty list', async () => {
  const first = show(new Refusal(409, 'The helper failed'))
  await screen.findByText('The helper failed')
  expect(screen.queryByText(/No torrent client is running/)).toBeNull()
  expect(count('Seeding')).toBe('—')
  first.routes['GET /api/downloads'] = two
  await act(first.refresh)
  await screen.findByText('Debian')
  expect(screen.queryByText('The helper failed')).toBeNull()
  first.routes['GET /api/downloads'] = new Refusal(409, 'The helper failed')
  await act(first.refresh)
  await screen.findByText('The helper failed')
  expect(names()).toHaveLength(3)
})

test('Refresh reads the torrents again', async () => {
  const { asked } = show(two)
  await screen.findByText('Debian')
  fireEvent.click(button(/^Refresh/))
  await waitFor(() => expect(asked('GET /api/downloads')).toHaveLength(2))
})

test('a torrent shows its own client, user, status, progress, size and ratio', async () => {
  show([client('rtorrent', 'admin', [torrent('Debian', 'stopped', { progress: 0.5, size: 2048, ratio: 0.25 })]), client('deluge', 'other', [])])
  const row = (await screen.findByText('Debian')).closest('tr')!
  expect([...row.children].map((c) => c.textContent)).toEqual(['Debian', 'rTorrent · admin', 'Stopped', '50%', '2.0 KB', '0.25'])
})

test('the speeds are those of the client picked, named with its user', async () => {
  show([client('rtorrent', 'admin', [], { down: 1024 }), client('deluge', 'other', [], { down: 2048 })])
  await screen.findAllByText(/Deluge/)
  expect(button(/^Downloading/).textContent).toContain('3.0 KB/s')
  expect(button(/^Deluge/).textContent).toContain('Deluge · other')
  fireEvent.click(button(/^Deluge/))
  expect(button(/^Downloading/).textContent).toContain('2.0 KB/s')
})
