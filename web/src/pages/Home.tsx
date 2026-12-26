import { Suspense } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { ExternalLink, LayoutGrid } from 'lucide-react'
import { useApps, useMeta, useQuota } from '@/lib/queries'
import { DISK_CRITICAL, useAttention } from '@/lib/attention'
import { appUrl, isRunning } from '@/lib/apps'
import { bytes } from '@/lib/format'
import { useLayout } from '@/lib/layout'
import { lazyPart } from '@/lib/lazyPart'
import { AppIcon } from '@/components/AppIcon'
import { Board, Card, CardHead, Empty, ErrorNote, Spinner } from '@/components/ui'
import { DownloadsSummary, Overview, Resources, Storage } from './Overview'
import { Software } from './Updates'

// the charts library loads only where a chart shows
const Traffic = lazyPart(() => import('./SystemCharts').then((m) => m.BandwidthChart))
const Load = lazyPart(() => import('./SystemCharts').then((m) => m.HistoryCharts))

function Chip({ to, tone, children }: { to: string; tone: 'danger' | 'info' | 'warn'; children: React.ReactNode }) {
  const tones = { danger: 'border-danger/40 bg-danger/10', info: 'border-info/40 bg-info/10', warn: 'border-warn/40 bg-warn/10' }
  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-transform active:scale-[0.97] ${tones[tone]}`}
    >
      {children}
    </Link>
  )
}

function OpenApps() {
  const apps = useApps()
  // a web page with no service of its own (ruTorrent, a directory listing) is always there to open
  const list = (apps.data?.apps ?? []).filter((a) => a.installed && appUrl(a) && (isRunning(a) || a.status === 'none'))
  return (
    <Card>
      <CardHead icon={<LayoutGrid className="size-4" />} title="Open an app" hint={apps.data ? `${list.length} running with a web page` : undefined} />
      {apps.isPending ? (
        <Spinner />
      ) : !apps.data ? (
        <ErrorNote error={apps.error} />
      ) : list.length === 0 ? (
        <Empty title="No running app has a web page" />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2 px-5 pb-5">
          {list.map((a) => (
            <li key={a.id}>
              <a
                href={appUrl(a)!}
                target="_blank"
                rel="noreferrer"
                className="group flex items-center gap-2.5 rounded-xl border border-line bg-surface-2/40 p-2 text-sm font-semibold transition-transform hover:border-accent/50 active:scale-[0.98]"
              >
                <AppIcon name={a.name} category={a.category} className="size-7 text-[11px]" />
                <span className="min-w-0 flex-1 truncate">{a.name}</span>
                <ExternalLink className="size-3.5 text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Another user's home: their apps and torrents, their quota, and the server's load. */
function UserHome() {
  const meta = useMeta()
  const a = useAttention()
  const quota = useQuota()
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{meta.data ? `Hello, ${meta.data.user}` : 'Hello'}</h1>
        <p className="mt-1 text-sm text-muted">
          {a.loaded ? (a.installed ? `${a.running} of your ${a.installed} apps are running.` : 'No app runs under your name yet: ask the admin.') : ''}
        </p>
      </div>
      {a.failed.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {a.failed.map((f) => (
            <Chip key={f.id} to="/apps?show=stopped" tone="danger">
              <span className="size-2 rounded-full bg-danger" /> {f.name} failed
            </Chip>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-4">
        {quota.data?.available && <Storage />}
        <Resources />
        <DownloadsSummary />
      </div>
      <Suspense fallback={<Card className="h-80">{null}</Card>}>
        <Load />
      </Suspense>
      <OpenApps />
    </div>
  )
}

export function Home() {
  const meta = useMeta()
  if (meta.data && !meta.data.admin) return <UserHome />
  return <AdminHome />
}

function AdminHome() {
  const [params] = useSearchParams()
  const mode = params.get('mode')
  const meta = useMeta()
  const a = useAttention()
  const layout = useLayout()
  const things = a.failed.length + a.system + (a.apps2update ? 1 : 0) + (a.self ? 1 : 0) + (a.pkgs ? 1 : 0)
  if (mode === 'packages') return <Navigate to="/apps?show=available" replace />
  if (mode === 'updates') return <Navigate to="/apps?show=updates" replace />
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">{meta.data ? `Hello, ${meta.data.master}` : 'Hello'}</h1>
        <p className="mt-1 text-sm text-muted">
          {a.loaded ? `${a.running} of ${a.installed} apps are running. ` : ''}
          {things > 0
            ? `${things === 1 ? 'One thing needs' : `${things} things need`} a look. `
            : a.checked && !a.failedCheck
              ? 'No alert on the apps, updates or disks.'
              : ''}
          {a.failedCheck && 'Some checks could not run.'}
        </p>
      </div>
      {things > 0 && (
        <div className="flex flex-wrap gap-2">
          {a.failed.map((f) => (
            <Chip key={f.id} to="/apps?show=stopped" tone="danger">
              <span className="size-2 rounded-full bg-danger" /> {f.name} failed
            </Chip>
          ))}
          {a.failingDisks.map((d) => (
            <Chip key={d.device} to="/system?tab=health" tone="danger">
              {d.device} fails its SMART check
            </Chip>
          ))}
          {a.memoryErrors > 0 && (
            <Chip to="/system?tab=health" tone="danger">
              {a.memoryErrors} uncorrected memory error{a.memoryErrors === 1 ? '' : 's'}
            </Chip>
          )}
          {a.wornDisks.map((d) => (
            <Chip key={d.device} to="/system?tab=health" tone="warn">
              {d.device} has {d.reallocated} reallocated sector{d.reallocated === 1 ? '' : 's'}
            </Chip>
          ))}
          {a.raid.map((r) => (
            <Chip key={r.name} to="/system?tab=health" tone={r.health === 'rebuilding' ? 'warn' : 'danger'}>
              RAID {r.name} is {r.health}
            </Chip>
          ))}
          {a.fullDisks.map((d) => (
            <Chip key={d.mount} to="/system?tab=health" tone={d.percent >= DISK_CRITICAL ? 'danger' : 'warn'}>
              {d.mount} is {Math.floor(d.percent)}% full, {bytes(d.free)} left
            </Chip>
          ))}
          {a.reboot && (
            <Chip to="/system" tone="warn">
              <span title={a.reboot.packages.join(', ') || (a.reboot.kernel ? `kernel ${a.reboot.kernel}` : undefined)}>Reboot required</span>
            </Chip>
          )}
          {a.apps2update > 0 && (
            <Chip to="/apps?show=updates" tone="info">
              {a.apps2update} app update{a.apps2update === 1 ? '' : 's'}
            </Chip>
          )}
          {a.self > 0 && (
            <Chip to="/updates" tone="info">
              swizzin or swizdash update
            </Chip>
          )}
          {a.pkgs > 0 && (
            <Chip to="/updates" tone="warn">
              {a.pkgs} system package{a.pkgs === 1 ? '' : 's'}
            </Chip>
          )}
        </div>
      )}
      {layout === 'mosaique' ? (
        <Board>
          <Resources />
          <Storage />
          <DownloadsSummary />
          <Software />
          {/* the chart's height, held while it loads: the widgets keep their column */}
          <Suspense fallback={<Card className="h-80">{null}</Card>}>
            <Traffic />
          </Suspense>
          <OpenApps />
        </Board>
      ) : (
        <>
          <Overview />
          <OpenApps />
        </>
      )}
    </div>
  )
}
