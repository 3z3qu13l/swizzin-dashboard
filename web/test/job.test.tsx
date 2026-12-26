import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { RunningJob } from '@/components/RunningJob'
import { useAppUpdates } from '@/lib/queries'
import { app, job, meta, page } from './page'

const lines = (n: number) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n')

// jsdom lays nothing out: 20 px a line, in a window of 300 px
Object.defineProperties(Element.prototype, {
  scrollHeight: {
    get(this: Element) {
      return (this.textContent ?? '').split('\n').length * 20
    },
  },
  clientHeight: { get: () => 300 },
})

function start(log = 'start') {
  const routes: Record<string, unknown> = {
    'GET /api/meta': meta('admin', true),
    'GET /api/apps': { apps: [app('sonarr', 'Sonarr')] },
    'GET /api/updates/apps': [],
  }
  const set = (j: ReturnType<typeof job>) => {
    routes['GET /api/jobs'] = [j]
    routes['GET /api/jobs/1-install-sonarr'] = j
  }
  set(job('running', log))
  // the counters of the menu read the updates on every page
  const Counter = () => <p>{useAppUpdates().data ? 'updates read' : ''}</p>
  const p = page(
    <>
      <RunningJob />
      <Counter />
    </>,
    routes,
  )
  /** The job moves on, and the page asks for it. */
  const moveOn = async (j: ReturnType<typeof job>) => {
    set(j)
    await act(p.refresh)
  }
  return { ...p, set, moveOn }
}

const open = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /installing Sonarr/ }))
  const log = await screen.findByLabelText('box log')
  await waitFor(() => expect(log.textContent).not.toContain('Waiting'))
  return log
}
const fromEnd = (el: Element) => el.scrollHeight - el.scrollTop

test('the window of a followed job stays when it fails, and says so', async () => {
  const { moveOn } = start()
  await open()
  await moveOn(job('failed', 'start\nit broke', 1))
  // the job is over: its banner goes, not the window
  await waitFor(() => expect(screen.queryByText(/Install and Remove wait for it/)).toBeNull())
  expect((await screen.findByRole('dialog')).textContent).toContain('Failed, exit code 1')
  expect(screen.getByLabelText('box log').textContent).toContain('it broke')
})

test('the window of a followed job says when it succeeds, and closes on demand', async () => {
  const { moveOn } = start()
  await open()
  await moveOn(job('success', 'start\ndone', 0))
  expect((await screen.findByRole('dialog')).textContent).toContain('Sonarr installed')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('the log opens at its end and follows it, however many lines come at once', async () => {
  const { moveOn } = start(lines(100))
  const log = await open()
  await waitFor(() => expect(fromEnd(log)).toBeLessThanOrEqual(300))
  await moveOn(job('running', lines(200)))
  await waitFor(() => expect(log.textContent).toContain('line 200'))
  expect(fromEnd(log)).toBeLessThanOrEqual(300)
})

test('the log stays where the reader scrolled, and follows again once back at its end', async () => {
  const { moveOn } = start(lines(100))
  const log = await open()
  fireEvent.scroll(log, { target: { scrollTop: 400 } })
  await moveOn(job('running', lines(200)))
  await waitFor(() => expect(log.textContent).toContain('line 200'))
  expect(log.scrollTop).toBe(400)
  fireEvent.scroll(log, { target: { scrollTop: log.scrollHeight - 300 } })
  await moveOn(job('running', lines(300)))
  await waitFor(() => expect(log.textContent).toContain('line 300'))
  expect(fromEnd(log)).toBeLessThanOrEqual(300)
})

test('the apps to update are read again when a job ends, without its window', async () => {
  const { moveOn, asked } = start()
  await screen.findByRole('button', { name: /installing Sonarr/ })
  await screen.findByText('updates read')
  // refresh itself reads them once: one more time is the end of the job
  const before = asked('GET /api/updates/apps').length
  await moveOn(job('running', 'start'))
  expect(asked('GET /api/updates/apps').length - before).toBe(1)
  await moveOn(job('success', 'done', 0))
  await waitFor(() => expect(asked('GET /api/updates/apps').length - before).toBe(3))
})

test('the log opens at its end again, wherever it was left', async () => {
  start(lines(100))
  fireEvent.scroll(await open(), { target: { scrollTop: 0 } })
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(fromEnd(await open())).toBeLessThanOrEqual(300)
})

test('the window asks by itself until the job ends, and no more after', { timeout: 10_000 }, async () => {
  const { set, asked } = start()
  await open()
  set(job('success', 'start\ndone', 0))
  // the page's own poll, every 1.5 s
  await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('Sonarr installed'), { timeout: 4000 })
  const reads = asked('GET /api/jobs/1-install-sonarr').length
  await new Promise((r) => setTimeout(r, 2000))
  expect(asked('GET /api/jobs/1-install-sonarr').length).toBe(reads)
})
