import { Fragment, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Eye, EyeOff, ExternalLink, Play, RotateCw, ScrollText, Square, Trash2 } from 'lucide-react'
import { get, post, type AppInfo, type AppRow, type AppUpdate, type Journal } from '@/lib/api'
import { appUrl, isRunning, listedApps } from '@/lib/apps'
import { useAdmin, useAppUpdates, useApps, useMeta, useRunningJob } from '@/lib/queries'
import { usePaged } from '@/lib/hooks'
import { cn } from '@/lib/format'
import { useLayout } from '@/lib/layout'
import { AppIcon } from '@/components/AppIcon'
import { Badge, Board, Button, Card, CardHead, ConfirmActions, CopyButton, Dialog, Empty, ErrorNote, Pager, SearchInput, Spinner } from '@/components/ui'
import { JobConfirm } from '@/components/JobConfirm'
import { JobDialog } from '@/components/JobDialog'
import { statusLabel, statusTone } from '@/lib/status'

type ControlFilter = 'installed' | 'running' | 'stopped'

type ServiceAction = { action: 'start' | 'stop' | 'restart'; unit?: string }

/** Starts at once; stop and restart are asked first: they cut the app off for whoever uses it, a remote access included. */
function useServiceAction(app: AppRow) {
  const qc = useQueryClient()
  const svc = useMutation({
    mutationFn: (v: ServiceAction) => post(`/api/apps/${app.id}/service`, v),
    onSettled: () => qc.invalidateQueries({ queryKey: ['apps'] }),
  })
  const [ask, setAsk] = useState<ServiceAction | null>(null)
  const me = useMeta().data?.user
  // for the admin, the app's own button acts on every user's instance
  const users = [...new Set(app.units.flatMap((u) => (u.user && (!ask?.unit || ask.unit === u.unit) ? [u.user] : [])))]
  const run = (v: ServiceAction) => (v.action === 'start' ? svc.mutate(v) : setAsk(v))
  const verb = ask?.action === 'stop' ? 'Stop' : 'Restart'
  const dialog = (
    <Dialog
      open={!!ask}
      onOpenChange={(o) => !o && setAsk(null)}
      title={`${verb} ${ask?.unit ?? app.name}?`}
      description={
        ask?.action === 'stop'
          ? 'It stays stopped until it is started again: whoever uses it, through its page or as an access to the server, is cut off.'
          : 'It is down while it starts again: whoever uses it is cut off for that time.'
      }
    >
      {users.some((u) => u !== me) && (
        <p className="mb-4 text-sm text-warn">
          It concerns {users.length} user{users.length === 1 ? '' : 's'}: {users.join(', ')}.
        </p>
      )}
      <ConfirmActions error={null} busy={false} label={verb} onCancel={() => setAsk(null)} onConfirm={() => (ask && svc.mutate(ask), setAsk(null))} />
    </Dialog>
  )
  return { svc, run, dialog }
}
type Service = ReturnType<typeof useServiceAction>

/** The last lines of a unit's journal, to see why it stopped without SSH. */
function JournalDialog({ app, unit, onClose }: { app: AppRow; unit: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['journal', app.id, unit],
    queryFn: () => get<Journal>(`/api/apps/${app.id}/journal?unit=${encodeURIComponent(unit ?? '')}`),
    enabled: !!unit,
  })
  const j = q.data
  return (
    <Dialog
      open={!!unit}
      onOpenChange={(o) => !o && onClose()}
      wide
      title={`${unit ?? ''} logs`}
      description="The last 100 lines of its systemd journal, 200 KB at most. They may show API keys or links with tokens: do not paste them in public."
    >
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !j ? (
        <Spinner />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            {j.active === 'active' ? 'Running' : (j.active ?? 'Unknown')}
            {j.sub && j.sub !== j.active ? ` (${j.sub})` : ''}
            {j.since ? ` since ${j.since}` : ''}
            {j.restarts ? `, restarted ${j.restarts} time${j.restarts === 1 ? '' : 's'} by systemd` : ''}
          </p>
          {j.timedOut && <p className="text-sm text-warn">The journal took too long to read: these lines may be incomplete.</p>}
          {j.lines.length ? (
            <pre className="max-h-[60vh] overflow-auto rounded-lg bg-surface-2 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
              {j.lines.join('\n')}
            </pre>
          ) : (
            <p className="text-sm text-muted">The journal has no line for this service.</p>
          )}
          <Button onClick={() => void q.refetch()} disabled={q.isFetching}>
            <RotateCw className="size-4" /> Refresh
          </Button>
        </div>
      )}
    </Dialog>
  )
}

const pathLabels: Record<string, string> = { config: 'Configuration', data: 'Data', log: 'Logs', install: 'Program' }

/** an app's services, files and access; `narrow` stacks them, for a Mosaïque column */
function Details({ app, service, onRemove, narrow }: { app: AppRow; service: Service; onRemove: (() => void) | null; narrow?: boolean }) {
  const { svc, run } = service
  // files and API keys are the admin's: another user only gets the services and the address
  const admin = useAdmin()
  const info = useQuery({ queryKey: ['appinfo', app.id], queryFn: () => get<AppInfo>(`/api/apps/${app.id}/info`), enabled: admin })
  const [showKey, setShowKey] = useState(false)
  const [logs, setLogs] = useState<string | null>(null)
  return (
    <div className={cn('grid gap-6 bg-surface-2/40 px-5 py-4', !narrow && (admin ? 'md:grid-cols-3' : 'md:grid-cols-2'))}>
      <JournalDialog app={app} unit={logs} onClose={() => setLogs(null)} />
      <div>
        <h4 className="mb-2 text-xs font-semibold text-muted">Services</h4>
        {app.units.length === 0 ? (
          <p className="text-sm text-muted">This app has no background service.</p>
        ) : (
          <ul className="space-y-1.5">
            {app.units.map((u) => {
              const running = u.active === 'active' || u.active === 'activating' || u.active === 'reloading'
              return (
                <li key={u.unit} className="flex items-center gap-2 text-sm">
                  <span className={cn('size-1.5 rounded-full', running ? 'bg-accent' : u.active === 'failed' ? 'bg-danger' : 'bg-muted/50')} />
                  <code className="flex-1 truncate font-mono text-xs">{u.unit}</code>
                  <span className="text-xs text-muted">{u.active === 'active' ? 'running' : u.active}</span>
                  <Button size="icon" variant="ghost" aria-label={`Logs of ${u.unit}`} title={`Logs of ${u.unit}`} onClick={() => setLogs(u.unit)}>
                    <ScrollText className="size-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`${running ? 'Stop' : 'Start'} ${u.unit}`}
                    title={`${running ? 'Stop' : 'Start'} ${u.unit}`}
                    onClick={() => run({ action: running ? 'stop' : 'start', unit: u.unit })}
                    disabled={svc.isPending || (running && !app.canStop)}
                  >
                    {running ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {admin && (
        <div>
          <h4 className="mb-2 text-xs font-semibold text-muted">Files</h4>
          {info.isPending ? (
            <Spinner />
          ) : info.error ? (
            <p className="text-sm text-danger">{info.error.message}</p>
          ) : Object.keys(info.data.paths).length === 0 ? (
            <p className="text-sm text-muted">No known files for this app.</p>
          ) : (
            <dl className="space-y-2">
              {Object.entries(info.data.paths).map(([k, p]) => (
                <div key={k}>
                  <dt className="flex items-center gap-2 text-xs text-muted">
                    {pathLabels[k] ?? k}
                    {!p.exists && <Badge tone="amber">missing</Badge>}
                  </dt>
                  <dd className="flex items-center gap-1">
                    <code className={cn('flex-1 truncate font-mono text-xs', !p.exists && 'text-muted line-through')}>{p.path}</code>
                    <CopyButton text={p.path} label="Copy path" />
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
      <div>
        <h4 className="mb-2 text-xs font-semibold text-muted">Access</h4>
        <dl className="space-y-2 text-sm">
          {appUrl(app) && (
            <div>
              <dt className="text-xs text-muted">Address</dt>
              <dd className="flex items-center gap-1">
                <code className="flex-1 truncate font-mono text-xs">{appUrl(app)}</code>
                <CopyButton text={appUrl(app)!} label="Copy address" />
              </dd>
            </div>
          )}
          {app.port && (
            <div>
              <dt className="text-xs text-muted">Local port</dt>
              <dd className="font-mono text-xs">{app.port}</dd>
            </div>
          )}
          {info.data?.apikey && (
            <div>
              <dt className="text-xs text-muted">API key</dt>
              <dd className="flex items-center gap-1">
                <code className="flex-1 truncate font-mono text-xs">{showKey ? info.data.apikey : '•'.repeat(24)}</code>
                <Button variant="ghost" size="icon" aria-label={showKey ? 'Hide API key' : 'Show API key'} onClick={() => setShowKey((s) => !s)}>
                  {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </Button>
                <CopyButton text={info.data.apikey} label="Copy API key" />
              </dd>
            </div>
          )}
          {!appUrl(app) && !app.port && !info.data?.apikey && <p className="text-muted">No web interface.</p>}
        </dl>
      </div>
      {admin && (
        <div className={cn('flex flex-wrap items-center gap-3 border-t border-line pt-3', !narrow && 'md:col-span-3')}>
          <Button size="sm" variant="ghost" className="text-danger hover:text-danger" disabled={!app.canRemove || !onRemove} onClick={() => onRemove?.()}>
            <Trash2 className="size-4" /> Remove {app.name}
          </Button>
          {app.note && <p className="flex-1 text-xs text-muted">{app.note}</p>}
        </div>
      )}
    </div>
  )
}

/** start or stop, restart, and open in a new tab */
function Actions({ app, service }: { app: AppRow; service: Service }) {
  const { svc, run } = service
  const url = appUrl(app)
  const running = isRunning(app)
  return (
    <div className="flex justify-end gap-1">
      {app.units.length > 0 && (
        <>
          {(app.canStop || !running) && (
            <Button
              variant="ghost"
              size="icon"
              busy={svc.isPending && svc.variables?.action !== 'restart'}
              disabled={svc.isPending}
              aria-label={running ? `Stop ${app.name}` : `Start ${app.name}`}
              title={running ? 'Stop' : 'Start'}
              className={running ? 'hover:text-danger' : 'hover:text-accent'}
              onClick={() => run({ action: running ? 'stop' : 'start' })}
            >
              {!(svc.isPending && svc.variables?.action !== 'restart') && (running ? <Square className="size-4" /> : <Play className="size-4" />)}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            busy={svc.isPending && svc.variables?.action === 'restart'}
            disabled={svc.isPending}
            aria-label={`Restart ${app.name}`}
            title="Restart"
            onClick={() => run({ action: 'restart' })}
          >
            {!(svc.isPending && svc.variables?.action === 'restart') && <RotateCw className="size-4" />}
          </Button>
        </>
      )}
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          title="Open"
          aria-label={`Open ${app.name}`}
          className="grid size-8 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"
        >
          <ExternalLink className="size-4" />
        </a>
      )}
    </div>
  )
}

/** Mosaïque: one app in its category's widget, its details unfolded below it */
function Item({
  app,
  update,
  open,
  onToggle,
  onRemove,
}: {
  app: AppRow
  update?: AppUpdate
  open: boolean
  onToggle: () => void
  onRemove: (() => void) | null
}) {
  const service = useServiceAction(app)
  const { svc } = service
  return (
    <li className="border-t border-line first:border-t-0">
      <div className="flex items-center gap-2 py-2 pr-3 pl-2">
        <Button variant="ghost" size="icon" onClick={onToggle} aria-expanded={open} aria-label={`Details of ${app.name}`}>
          <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
        </Button>
        <AppIcon name={app.name} category={app.category} className="size-7 text-[11px]" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{app.name}</p>
          <p className="truncate font-mono text-xs text-muted">{app.version ?? ' '}</p>
        </div>
        {update?.state === 'update' && (
          <Badge tone="blue">
            {update.available}
            <span className="sr-only"> available</span>
          </Badge>
        )}
        {!isRunning(app) && <Badge tone={statusTone[app.status]}>{statusLabel[app.status]}</Badge>}
        <Actions app={app} service={service} />
        {service.dialog}
      </div>
      {svc.error && <p className="px-3 pb-2 text-right text-xs text-danger">{svc.error.message}</p>}
      {open && <Details app={app} service={service} onRemove={onRemove} narrow />}
    </li>
  )
}

function Row({
  app,
  update,
  open,
  onToggle,
  onRemove,
}: {
  app: AppRow
  update?: AppUpdate
  open: boolean
  onToggle: () => void
  onRemove: (() => void) | null
}) {
  const service = useServiceAction(app)
  const { svc } = service
  return (
    <Fragment>
      <tr className={cn('border-t border-line', open && 'bg-surface-2/40')}>
        <td className="w-10 pl-3">
          <Button variant="ghost" size="icon" onClick={onToggle} aria-expanded={open} aria-label={`Details of ${app.name}`}>
            <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} />
          </Button>
        </td>
        <td className="py-3 pr-3">
          <div className="flex items-center gap-3">
            <AppIcon name={app.name} category={app.category} />
            <div className="min-w-0">
              <p className="flex items-center gap-2 font-semibold">
                <span className="truncate">{app.name}</span>
                {/* the version column, which has the full badge, is hidden on small screens */}
                {update?.state === 'update' && (
                  <Badge tone="blue" className="md:hidden">
                    update
                  </Badge>
                )}
              </p>
              <p className="truncate text-xs text-muted">{app.category}</p>
            </div>
          </div>
        </td>
        <td className="px-3">
          <Badge tone={statusTone[app.status]}>{statusLabel[app.status]}</Badge>
        </td>
        <td className="hidden px-3 font-mono text-xs md:table-cell">
          {app.version ?? <span className="text-muted">—</span>}
          {update?.state === 'update' && (
            <Badge tone="blue" className="ml-2 font-sans">
              {update.available} available
            </Badge>
          )}
        </td>
        <td className="hidden px-3 font-mono text-xs text-muted lg:table-cell">{app.port ?? '—'}</td>
        <td className="pr-4">
          <Actions app={app} service={service} />
          {service.dialog}
          {svc.error && <p className="mt-1 text-right text-xs text-danger">{svc.error.message}</p>}
        </td>
      </tr>
      {open && (
        <tr>
          <td colSpan={6} className="p-0">
            <Details app={app} service={service} onRemove={onRemove} />
          </td>
        </tr>
      )}
    </Fragment>
  )
}

export function AppControl({ filter }: { filter: ControlFilter }) {
  const q = useApps()
  const updates = useAppUpdates()
  const updateOf = useMemo(() => new Map((updates.data ?? []).map((u) => [u.id, u])), [updates.data])
  const busy = !!useRunningJob()
  const [remove, setRemove] = useState<AppRow | null>(null)
  const [job, setJob] = useState<{ id: string; name: string } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const installed = useMemo(() => listedApps(q.data?.apps ?? []), [q.data])
  const running = installed.filter(isRunning)
  const stopped = installed.filter((a) => a.status === 'stopped' || a.status === 'failed')
  const [text, setText] = useState('')
  const t = text.trim().toLowerCase()
  const listed = filter === 'running' ? running : filter === 'stopped' ? stopped : installed
  const rows = listed
    .filter((a) => !t || `${a.name} ${a.category}`.toLowerCase().includes(t))
    // a failed app needs a look before one stopped on purpose
    .sort((a, b) => Number(b.status === 'failed') - Number(a.status === 'failed'))
  const { shown, pager, reset } = usePaged(rows)
  const mosaique = useLayout() === 'mosaique'
  const categories = useMeta().data?.categories ?? []
  const admin = useAdmin()

  const search = (
    <SearchInput value={text} onChange={(v) => (setText(v), reset())} label="Find an app" className={cn('max-w-sm', !mosaique && 'mx-5 mt-4 mb-2')} />
  )
  // loading, failed, or nothing to list: the same note in both layouts
  const state = q.isPending ? (
    <Spinner />
  ) : q.error ? (
    <ErrorNote error={q.error} />
  ) : rows.length === 0 ? (
    <Empty title={t ? 'No app matches' : filter === 'installed' ? (admin ? 'No app installed yet' : 'No app runs under your name') : `No ${filter} app`}>
      {!t && filter === 'installed' && (admin ? 'Install one from Available.' : 'Ask the admin to set one up for you.')}
    </Empty>
  ) : null
  const dialogs = (
    <>
      <JobConfirm
        key={remove ? `remove-${remove.id}` : 'none'}
        app={remove}
        kind="remove"
        onClose={() => setRemove(null)}
        onStarted={(id, name) => setJob({ id, name })}
      />
      <JobDialog id={job?.id ?? null} name={job?.name ?? ''} onClose={() => setJob(null)} />
    </>
  )

  if (mosaique) {
    // every app shown, no pages: a widget per category, in the catalog's order, then any category it lacks. The
    // widgets come from the list before the search, which only empties them: each keeps its place in the Board
    const cats = [...categories, ...new Set(listed.map((a) => a.category).filter((c) => !categories.includes(c)))]
    const groups = cats.filter((cat) => listed.some((a) => a.category === cat)).map((cat) => ({ cat, apps: rows.filter((a) => a.category === cat) }))
    return (
      <div className="space-y-4">
        {search}
        {state ? (
          <Card>{state}</Card>
        ) : (
          <Board>
            {groups.map((g) =>
              // a category the search empties keeps its slot, empty
              g.apps.length === 0 ? (
                <Fragment key={g.cat} />
              ) : (
                <Card key={g.cat}>
                  <CardHead title={g.cat} hint={`${g.apps.length} app${g.apps.length === 1 ? '' : 's'}`} />
                  <ul className="pb-2">
                    {g.apps.map((a) => (
                      <Item
                        key={a.id}
                        app={a}
                        update={updateOf.get(a.id)}
                        open={open === a.id}
                        onToggle={() => setOpen(open === a.id ? null : a.id)}
                        onRemove={busy ? null : () => setRemove(a)}
                      />
                    ))}
                  </ul>
                </Card>
              ),
            )}
          </Board>
        )}
        {dialogs}
      </div>
    )
  }

  return (
    <Card>
      {search}
      {state ?? (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="w-10" />
                  <th className="py-2 pr-3 font-medium">Application</th>
                  <th className="px-3 font-medium">Status</th>
                  <th className="hidden px-3 font-medium md:table-cell">Version</th>
                  <th className="hidden px-3 font-medium lg:table-cell">Port</th>
                  <th className="pr-4 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <Row
                    key={a.id}
                    app={a}
                    update={updateOf.get(a.id)}
                    open={open === a.id}
                    onToggle={() => setOpen(open === a.id ? null : a.id)}
                    onRemove={busy ? null : () => setRemove(a)}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...pager} />
        </>
      )}
      {dialogs}
    </Card>
  )
}
