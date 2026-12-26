import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import type { AppRow } from '@/lib/api'
import type { Layout } from '@/lib/layout'
import { AppControl } from '@/pages/AppControl'
import { app, meta, page, Refusal } from './page'

const service = 'POST /api/apps/rtorrent/service'
const show = (user: string, admin: boolean, apps: AppRow[], answer: unknown = { ok: true }) =>
  page(<AppControl filter="installed" />, {
    'GET /api/meta': meta(user, admin),
    'GET /api/apps': { apps },
    'GET /api/jobs': [],
    'GET /api/updates/apps': [],
    'GET /api/apps/rtorrent/info': { paths: {}, apikey: null },
    [service]: answer,
  })
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
const confirm = async (name: string) => fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }))
/** Leaves a request the time to go out: without it, "nothing was asked" is always true. */
const settle = () => act(async () => {})

afterEach(() => {
  delete document.documentElement.dataset.layout
})

// each layout has its own row, with the window and the error in it
describe.each<Layout>(['atelier', 'mosaique'])('in %s', (layout) => {
  test('stopping an app asks first, and names every user it runs for', async () => {
    document.documentElement.dataset.layout = layout
    const { asked } = show('admin', true, [app('rtorrent', 'rTorrent', ['admin', 'other'])])
    await click('Stop rTorrent')
    const text = (await screen.findByRole('dialog')).textContent
    expect(text).toContain('Stop rTorrent?')
    expect(text).toContain('2 users: admin, other')
    await settle()
    expect(asked(service)).toEqual([])
    await confirm('Stop')
    await waitFor(() => expect(asked(service)).toEqual([{ action: 'stop' }]))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('an action that fails shows why', async () => {
    document.documentElement.dataset.layout = layout
    show('admin', true, [app('rtorrent', 'rTorrent', ['admin'], { status: 'failed' })], new Refusal(409, 'Job for rtorrent@admin.service failed'))
    await click('Start rTorrent')
    expect(await screen.findByText('Job for rtorrent@admin.service failed')).toBeTruthy()
  })
})

test('Restart restarts once confirmed, and Cancel does nothing', async () => {
  const { asked } = show('admin', true, [app('rtorrent', 'rTorrent', ['admin'])])
  await click('Restart rTorrent')
  await confirm('Cancel')
  await settle()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(asked(service)).toEqual([])
  await click('Restart rTorrent')
  await confirm('Restart')
  await waitFor(() => expect(asked(service)).toEqual([{ action: 'restart' }]))
})

test("stopping one user's service names that user, and asks for that service only", async () => {
  const { asked } = show('admin', true, [app('rtorrent', 'rTorrent', ['admin', 'other'])])
  await click('Details of rTorrent')
  await click('Stop rtorrent@admin')
  expect((await screen.findByRole('dialog')).textContent).not.toContain('It concerns')
  await confirm('Cancel')
  await click('Stop rtorrent@other')
  expect((await screen.findByRole('dialog')).textContent).toContain('1 user: other')
  await confirm('Stop')
  await waitFor(() => expect(asked(service)).toEqual([{ action: 'stop', unit: 'rtorrent@other' }]))
})

test('a stopped app starts at once', async () => {
  const { asked } = show('other', false, [app('rtorrent', 'rTorrent', ['other'], { status: 'stopped' })])
  await click('Start rTorrent')
  await waitFor(() => expect(asked(service)).toEqual([{ action: 'start' }]))
  expect(screen.queryByRole('dialog')).toBeNull()
})
