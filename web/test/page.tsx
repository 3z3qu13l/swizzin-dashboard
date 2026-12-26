import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'
import type { AppRow, Job, Meta } from '@/lib/api'

/** Answers with an HTTP error, as the server does. */
export class Refusal {
  status: number
  error: string
  constructor(status: number, error: string) {
    this.status = status
    this.error = error
  }
}

/**
 * Renders a part of the page against a fake server. `routes`: the answer to each `GET /api/...` or `POST /api/...`, a 404
 * for the others; change it during the test, then `refresh` reads everything again instead of waiting for the next poll.
 * `asked`: the bodies sent to a route, in order. `address`: where the page is open, with its filters.
 */
export function page(part: ReactNode, routes: Record<string, unknown>, address = '/') {
  const requests: { route: string; body: unknown }[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const route = `${init.method} ${path}`
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ route, body })
    const answer = routes[route] ?? new Refusal(404, `no ${route} in this test`)
    return answer instanceof Refusal ? Response.json({ error: answer.error }, { status: answer.status }) : Response.json(answer)
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[address]}>{part}</MemoryRouter>
    </QueryClientProvider>,
  )
  const asked = (route: string) => requests.filter((r) => r.route === route).map((r) => r.body)
  return { asked, refresh: () => client.invalidateQueries() }
}

export const meta = (user: string, admin: boolean): Meta => ({
  version: '1.0.0',
  started: 0,
  boot: 0,
  master: admin ? user : null,
  user,
  admin,
  categories: ['Download Clients'],
})

/** An installed app, running for these users, or as one service for the whole server without any. */
export const app = (id: string, name: string, users: string[] = [], change: Partial<AppRow> = {}): AppRow => ({
  id,
  name,
  category: 'Download Clients',
  desc: '',
  installed: true,
  status: 'running',
  units: (users.length ? users : [null]).map((user) => ({ unit: user ? `${id}@${user}` : id, user, active: 'active', sub: 'running', enabled: 'enabled' })),
  web: null,
  port: null,
  link: null,
  version: '1.0',
  canInstall: false,
  canRemove: true,
  canStop: true,
  hasScripts: { install: true, remove: true },
  note: null,
  usedBy: [],
  backup: true,
  ...change,
})

export const job = (state: Job['state'], log: string, exitCode: number | null = null): Job => ({
  id: '1-install-sonarr',
  kind: 'install',
  app: 'sonarr',
  startedAt: Date.now(),
  state,
  exitCode,
  log,
})
