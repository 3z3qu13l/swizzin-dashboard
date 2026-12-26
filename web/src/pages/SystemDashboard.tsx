import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Activity, ArrowDownUp, ClipboardCopy, Cpu, Database, HardDrive, MemoryStick, Power, RefreshCw, Server } from 'lucide-react'
import { get, post, serverTime, type Meta, type Processes, type Summary } from '@/lib/api'
import { useApps, useBandwidth, useLive, useMeta, useProcesses, useRunningJob, useSummary } from '@/lib/queries'
import { ago, bytes, cn, duration, pct, rate } from '@/lib/format'
import { useNow } from '@/lib/hooks'
import { useLayout } from '@/lib/layout'
import { Bar, Board, Button, Card, CardHead, ConfirmActions, Dialog, ErrorNote, Menu, MenuItem, Segmented, Wide } from '@/components/ui'
import { BandwidthChart, HistoryCharts } from './SystemCharts'
import { Disks, Fail2ban, Hardware } from './SystemHealth'

function Tile({
  icon,
  label,
  value,
  detail,
  percent,
  color,
}: {
  icon: React.ReactNode
  label: string
  value: string
  detail: string
  percent?: number
  color?: string
}) {
  return (
    <Card className="px-5 py-4">
      <div className="flex items-center gap-2 text-sm text-muted">
        {icon}
        {label}
      </div>
      <p className="mt-2 text-2xl font-semibold">{value}</p>
      <p className="mt-0.5 truncate text-xs text-muted">{detail}</p>
      {percent != null && <Bar value={percent} className="mt-3" color={color} />}
    </Card>
  )
}

function Tiles() {
  const { live } = useLive()
  const s = useSummary()
  const bw = useBandwidth()
  const root = s.data?.disks[0]
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      <Tile
        icon={<Cpu className="size-4" />}
        label="CPU"
        value={pct(live?.cpu)}
        detail={live ? `Load ${live.load.map((l) => l.toFixed(2)).join(', ')}` : '—'}
        percent={live?.cpu}
        color="bg-cpu"
      />
      <Tile
        icon={<MemoryStick className="size-4" />}
        label="Memory"
        value={pct(live?.mem.percent)}
        detail={live ? `${bytes(live.mem.used)} of ${bytes(live.mem.total)}` : '—'}
        percent={live?.mem.percent}
        color="bg-mem"
      />
      <Tile
        icon={<HardDrive className="size-4" />}
        label="Disk"
        value={pct(root?.percent)}
        detail={root ? `${bytes(root.used)} of ${bytes(root.total)} on ${root.mount}` : '—'}
        percent={root?.percent}
        color="bg-disk"
      />
      <Tile
        icon={<ArrowDownUp className="size-4" />}
        label="Swap"
        value={live?.swap.total ? pct(live.swap.percent) : 'Off'}
        detail={live?.swap.total ? `${bytes(live.swap.used)} of ${bytes(live.swap.total)}` : 'No swap configured'}
        percent={live?.swap.total ? live.swap.percent : undefined}
        color="bg-swap"
      />
      <Tile
        icon={<ArrowDownUp className="size-4" />}
        label="Today"
        value={bw.data?.available ? bytes((bw.data.today?.rx ?? 0) + (bw.data.today?.tx ?? 0)) : '—'}
        detail={bw.data?.available ? `↓ ${bytes(bw.data.today?.rx)}  ↑ ${bytes(bw.data.today?.tx)}` : 'vnStat not available'}
      />
      <Tile
        icon={<ArrowDownUp className="size-4" />}
        label="This month"
        value={bw.data?.available ? bytes((bw.data.month?.rx ?? 0) + (bw.data.month?.tx ?? 0)) : '—'}
        detail={bw.data?.available ? `↓ ${bytes(bw.data.month?.rx)}  ↑ ${bytes(bw.data.month?.tx)}` : 'vnStat not available'}
      />
    </div>
  )
}

function Dl({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 px-5 pb-5 sm:grid-cols-3">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="mt-0.5 text-sm font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Processor() {
  const { live } = useLive()
  const cpu = useSummary().data?.cpu
  return (
    <Card>
      <CardHead icon={<Cpu className="size-4" />} title="Processor" hint={cpu?.model ?? ' '} />
      <Dl
        rows={[
          ['Cores', cpu ? `${cpu.cores} cores, ${cpu.threads} threads` : '—'],
          ['Frequency', cpu?.freq ? `${(cpu.freq / 1000).toFixed(2)} GHz` : '—'],
          ['Temperature', cpu?.temp != null ? `${cpu.temp.toFixed(0)}°C` : '—'],
          ['Usage', pct(live?.cpu)],
          ['Waiting for disks', pct(live?.iowait)],
          ['Load 1, 5, 15 min', live ? live.load.map((l) => l.toFixed(2)).join(', ') : '—'],
        ]}
      />
    </Card>
  )
}

function Memory() {
  const { live } = useLive()
  return (
    <Card>
      <CardHead icon={<MemoryStick className="size-4" />} title="Memory" hint={live ? `${bytes(live.mem.total)} installed` : ' '} />
      <Dl
        rows={[
          ['Used by apps', live ? bytes(live.mem.used) : '—'],
          ['Cache', live ? bytes(live.mem.cached) : '—'],
          ['Available', live ? bytes(live.mem.available) : '—'],
          ['Swap used', live?.swap.total ? `${bytes(live.swap.used)} of ${bytes(live.swap.total)}` : 'No swap'],
          ['Network now', live ? `↓ ${rate(live.net.rx)}  ↑ ${rate(live.net.tx)}` : '—'],
          ['Uptime', live ? duration(live.uptime) : '—'],
        ]}
      />
    </Card>
  )
}

function ProcList({
  title,
  rows,
  value,
  empty,
}: {
  title: string
  rows: Processes['cpu'] | undefined
  value: (p: Processes['cpu'][number]) => string
  empty: string
}) {
  return (
    <div>
      <h3 className="mb-2 text-xs text-muted">{title}</h3>
      {rows?.length ? (
        <ol className="grid gap-1.5">
          {rows.map((p) => (
            <li key={p.pid} className="flex items-baseline gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate font-medium" title={`PID ${p.pid}`}>
                {p.name}
              </span>
              <span className="truncate text-xs text-muted">{p.user}</span>
              <span className="w-20 shrink-0 text-right tabular-nums">{value(p)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">{rows ? empty : '—'}</p>
      )}
    </div>
  )
}

/** The five processes using the most CPU, and the five using the most memory: name and account only. */
function TopProcesses() {
  const q = useProcesses()
  const d = q.data
  return (
    <Card>
      <CardHead
        icon={<Activity className="size-4" />}
        title="Top processes"
        hint={d?.hidden ? 'Only swizdash’s own processes: /proc is mounted with hidepid' : 'CPU as a share of the whole machine, refreshed every 5 seconds'}
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : (
        <div className="grid gap-6 px-5 pb-5 sm:grid-cols-2">
          <ProcList title="By CPU" rows={d?.cpu} value={(p) => pct(p.cpu)} empty="Idle: no process used CPU" />
          <ProcList title="By memory" rows={d?.memory} value={(p) => bytes(p.rss)} empty="No process found" />
        </div>
      )}
    </Card>
  )
}

function Inventory() {
  const s = useSummary()
  const meta = useMeta()
  const { live } = useLive()
  const qc = useQueryClient()
  const stats = useQuery({
    queryKey: ['historyStats'],
    queryFn: () => get<{ raw: number; rollup: number; bytes: number }>('/api/history/stats'),
    refetchInterval: 60_000,
  })
  const [confirm, setConfirm] = useState(false)
  const clear = useMutation({
    mutationFn: () => post('/api/history/clear'),
    onSuccess: () => {
      setConfirm(false)
      void qc.invalidateQueries({ queryKey: ['history'] })
      void qc.invalidateQueries({ queryKey: ['historyStats'] })
    },
  })
  const o = s.data?.os
  return (
    <Card>
      <CardHead icon={<Server className="size-4" />} title="Server" hint={o?.hostname ?? ' '} />
      <Dl
        rows={[
          ['System', o?.os ?? '—'],
          ['Kernel', o?.kernel ?? '—'],
          ['Up for', live ? duration(live.uptime) : '—'],
          ['nginx', o?.nginx ?? '—'],
          ['Node.js', o?.node ?? '—'],
          ['swizzin', o?.swizzin ?? '—'],
          ['swizdash', meta.data?.version ?? '—'],
          ['Running since', meta.data ? ago(serverTime(meta.data.started)) : '—'],
          ['Signed in as', meta.data?.master ?? '—'],
        ]}
      />
      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3 text-sm">
        <Database className="size-4 text-muted" />
        <span className="flex-1 text-muted">
          History store: {stats.data ? `${(stats.data.raw + stats.data.rollup).toLocaleString()} points, ${bytes(stats.data.bytes)}` : '—'}
        </span>
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
          Clear history
        </Button>
      </div>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Clear the history?"
        description="The charts start again from now. The apps and their data are not touched."
      >
        <ConfirmActions error={clear.error} busy={clear.isPending} label="Clear history" onCancel={() => setConfirm(false)} onConfirm={() => clear.mutate()} />
      </Dialog>
    </Card>
  )
}

/** Mounted with the open dialog only: it asks for the jobs every 5 s. The helper refuses too. */
function PowerJobNote() {
  const job = useRunningJob()
  const apps = useApps()
  if (!job) return null
  return (
    <p className="mb-3 text-sm text-warn">
      box is {job.kind === 'install' ? 'installing' : 'removing'} {apps.data?.apps.find((a) => a.id === job.app)?.name ?? job.app}: the server refuses to stop
      before its end.
    </p>
  )
}

function PowerDialog({ action, onClose }: { action: 'reboot' | 'poweroff' | null; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: async () => {
      const before = await get<Meta>('/api/meta')
      await post('/api/system/power', { action, confirm: action })
      return before
    },
  })
  // a later boot time means the machine itself restarted, not only swizdash
  // (the time comes from the uptime, a second either way)
  const rebooted = (now?: Meta) => !!now && !!m.data && now.boot > m.data.boot + 5000
  const back = useQuery({
    queryKey: ['power', 'back'],
    queryFn: () => get<Meta>('/api/meta'),
    enabled: m.isSuccess && action === 'reboot',
    retry: false,
    gcTime: 0,
    refetchInterval: (q) => (rebooted(q.state.data) ? false : 3000),
  })
  const isBack = rebooted(back.data)
  const now = useNow(5000)
  const late = m.isSuccess && !isBack && now - m.submittedAt > 5 * 60_000
  // the version, not the whole answer: its boot time moves by a few milliseconds at each request, and reading everything
  // again reads it too, without end
  const version = back.data?.version
  useEffect(() => {
    if (!isBack) return
    // another swizdash version came up with the server: its page files have new names
    if (version !== m.data?.version) window.location.reload()
    else void qc.invalidateQueries()
  }, [isBack, version, m.data, qc])
  const word = action ?? ''
  const label = action === 'reboot' ? 'Restart the server' : 'Shut down the server'
  return (
    <Dialog
      open={!!action}
      onOpenChange={(o) => !o && onClose()}
      title={`${label}?`}
      description={
        action === 'reboot'
          ? 'Every app stops for a few minutes, then starts again.'
          : 'Every app stops and the server stays off: you will need your host’s console to start it again.'
      }
    >
      {m.isSuccess ? (
        <div role="status">
          <p className="text-sm">
            {action === 'poweroff'
              ? 'The server shuts down in a few seconds.'
              : isBack
                ? 'The server is back up.'
                : late
                  ? 'The server is still not back after 5 minutes. Check it from your host’s console.'
                  : 'The server restarts in a few seconds. This window tells you when it is back up.'}
          </p>
          {(isBack || late) && (
            <div className="mt-4 flex justify-end">
              <Button autoFocus onClick={onClose}>
                Close
              </Button>
            </div>
          )}
        </div>
      ) : (
        <>
          <PowerJobNote />
          <label className="block text-sm">
            Type <code className="font-mono text-danger">{word}</code> to confirm
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="mt-2 h-9 w-full rounded-lg border border-line bg-surface-2 px-3 font-mono text-sm"
              autoComplete="off"
            />
          </label>
          {m.error && <p className="mt-2 text-sm text-danger">{m.error.message}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" disabled={typed !== word} busy={m.isPending} onClick={() => m.mutate()}>
              {label}
            </Button>
          </div>
        </>
      )}
    </Dialog>
  )
}

export function SystemDashboard() {
  const reboot = useSummary().data?.reboot
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'health' ? 'health' : 'activity'
  const qc = useQueryClient()
  const s = useSummary()
  const meta = useMeta()
  const { updatedAt } = useLive()
  const now = useNow(2000)
  const fresh = now - updatedAt < 10_000
  const [power, setPower] = useState<'reboot' | 'poweroff' | null>(null)
  const [copied, setCopied] = useState<'Copied' | 'Copy failed' | null>(null)
  const mosaique = useLayout() === 'mosaique'

  const diagnostics = async () => {
    const [summary, apps] = await Promise.all([
      get<Summary>('/api/summary'),
      get<{ apps: { id: string; installed: boolean; status: string; version: string | null }[] }>('/api/apps'),
    ])
    // the text is pasted in public: no server name and no account name (the master's is also the SSH and sudo
    // account), which a disk mounted in a home, or a ZFS root's rpool/USERDATA/<user>_…, would carry too. Debian's
    // installer names an LVM volume after the server
    const { master, os, disks, ...rest } = summary
    const { hostname, ...system } = os
    const anon = (s: string) =>
      [master, hostname].reduce(
        (t, name) => (name ? t.replaceAll(name, '<name>') : t),
        s
          .replace(/\/(home|media)\/[^/]+/g, '/$1/<user>')
          .replace(/USERDATA\/[^/\s]+/g, 'USERDATA/<user>')
          .replace(/^\/dev\/mapper\/.+/, '/dev/mapper/<volume>'),
      )
    return JSON.stringify(
      {
        swizdash: meta.data?.version,
        at: new Date().toISOString(),
        summary: { ...rest, os: system, disks: disks.map((d) => ({ ...d, mount: anon(d.mount), device: anon(d.device) })) },
        apps: apps.apps.filter((a) => a.installed).map(({ id, status, version }) => ({ id, status, version })),
      },
      null,
      2,
    )
  }

  const copy = async () => {
    try {
      // Safari writes to the clipboard only during the click, not after the requests: the write starts now and
      // takes the text when it arrives
      if (typeof ClipboardItem === 'undefined') await navigator.clipboard.writeText(await diagnostics())
      else await navigator.clipboard.write([new ClipboardItem({ 'text/plain': diagnostics().then((t) => new Blob([t], { type: 'text/plain' })) })])
      setCopied('Copied')
    } catch {
      setCopied('Copy failed')
    }
    setTimeout(() => setCopied(null), 1500)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1">
          <h1 className="flex items-center gap-3 text-3xl font-bold tracking-tight">
            System
            <span
              className={cn('size-2.5 rounded-full', fresh ? 'bg-accent' : 'bg-warn')}
              title={fresh ? 'Live' : 'Not updating'}
              role="status"
              aria-label={fresh ? 'Live' : 'Not updating'}
            />
          </h1>
          <p className="mt-1 text-sm text-muted">How the server is doing right now, and over the last 30 days.</p>
          {reboot?.required && (
            <p className="mt-2 text-sm text-warn">
              A reboot is pending
              {reboot.packages.length ? `: ${reboot.packages.join(', ')} asked for it` : reboot.kernel ? `: kernel ${reboot.kernel} is installed` : ''}. Use
              Power when the apps can stop for a minute.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void qc.invalidateQueries()}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
          <Button onClick={() => void copy()}>
            <ClipboardCopy className="size-4" /> {copied ?? 'Copy diagnostics'}
          </Button>
          <Menu
            trigger={
              <Button aria-label="Power">
                <Power className="size-4" /> Power
              </Button>
            }
          >
            <MenuItem onSelect={() => setPower('reboot')}>Restart the server</MenuItem>
            <MenuItem danger onSelect={() => setPower('poweroff')}>
              Shut down the server
            </MenuItem>
          </Menu>
        </div>
      </div>

      <Segmented
        value={tab}
        onChange={(t) => setParams(t === 'activity' ? {} : { tab: t }, { replace: true })}
        options={[
          { value: 'activity', label: 'Activity' },
          { value: 'health', label: 'Health' },
        ]}
      />
      {tab === 'activity' ? (
        <>
          {s.error ? <ErrorNote error={s.error} /> : <Tiles />}
          {mosaique ? (
            <Board>
              <Processor />
              <Memory />
              {/* two lists side by side, too wide for one column */}
              <Wide>
                <TopProcesses />
              </Wide>
              <BandwidthChart />
              <Wide>
                <HistoryCharts />
              </Wide>
            </Board>
          ) : (
            <>
              <div className="grid gap-4 lg:grid-cols-2">
                <Processor />
                <Memory />
              </div>
              <TopProcesses />
              <HistoryCharts />
              <BandwidthChart />
            </>
          )}
        </>
      ) : mosaique ? (
        <Board>
          {/* their content has its own grid, too wide for one column */}
          <Wide>
            <Hardware />
          </Wide>
          <Disks />
          <Inventory />
          <Wide>
            <Fail2ban />
          </Wide>
        </Board>
      ) : (
        <>
          <Hardware />
          <Disks />
          <Fail2ban />
          <Inventory />
        </>
      )}
      {/* a new dialog each time: no word typed or error left from the last one */}
      <PowerDialog key={power ?? 'none'} action={power} onClose={() => setPower(null)} />
    </div>
  )
}
