import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { NavLink, useLocation } from 'react-router'
import {
  ChevronDown,
  CircleArrowUp,
  Crown,
  Cpu,
  Download,
  ExternalLink,
  House,
  LayoutGrid,
  Menu as MenuIcon,
  MemoryStick,
  Network,
  Search,
  Server,
  X,
} from 'lucide-react'
import { useAdmin, useApps, useDownloads, useLive, useMeta } from '@/lib/queries'
import { DISK_CRITICAL, useAttention } from '@/lib/attention'
import { appUrl, listedApps } from '@/lib/apps'
import { cn, pct, rate } from '@/lib/format'
import { Spark } from './gauges'
import { useThemeColors } from '@/lib/hooks'
import { useLayout } from '@/lib/layout'
import { StatusDot } from './ui'
import { ThemePicker } from './ThemePicker'

/** Whether a media query matches, kept up to date. */
function useMedia(query: string) {
  const subscribe = useCallback(
    (cb: () => void) => {
      const q = window.matchMedia(query)
      q.addEventListener('change', cb)
      return () => q.removeEventListener('change', cb)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}

/** Mounted only where it shows: it polls the server every 2 s. */
function LiveStrip() {
  const { live, trail } = useLive()
  const c = useThemeColors()
  const items = [
    { icon: Cpu, label: 'CPU', value: pct(live?.cpu), color: c.cpu, values: trail.map((t) => t.cpu), max: 100 },
    { icon: MemoryStick, label: 'Memory', value: pct(live?.mem.percent), color: c.mem, values: trail.map((t) => t.mem.percent), max: 100 },
    { icon: Network, label: 'Network', value: live ? `↓ ${rate(live.net.rx)}` : '—', color: c.accent, values: trail.map((t) => t.net.rx) },
  ]
  return (
    <div className="flex items-center gap-5" aria-label="Live usage">
      {items.map((i) => (
        <div key={i.label} className="flex items-center gap-2.5" title={i.label}>
          <i.icon className="size-4 text-muted" aria-hidden />
          <span className="sr-only">{i.label}</span>
          <span className="w-[5.5rem] text-sm font-semibold whitespace-nowrap">{i.value}</span>
          {/* the trend lines need the width of a large screen: with them, the header overflows below 1280px */}
          <span className="hidden xl:contents">
            <Spark values={i.values} color={i.color} max={i.max} />
          </span>
        </div>
      ))}
    </div>
  )
}

function Software({ onNavigate }: { onNavigate: () => void }) {
  const apps = useApps()
  const meta = useMeta()
  const installed = useMemo(() => (apps.data?.apps ?? []).filter((a) => a.installed), [apps.data])
  const groups = (meta.data?.categories ?? []).map((cat) => ({ cat, apps: installed.filter((a) => a.category === cat) })).filter((g) => g.apps.length)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  if (!groups.length) return null
  return (
    <div className="mt-6">
      <p className="px-3 pb-2 text-xs font-semibold text-muted">Open</p>
      {groups.map((g) => {
        const isOpen = open[g.cat] ?? true
        return (
          <div key={g.cat}>
            <button
              onClick={() => setOpen((o) => ({ ...o, [g.cat]: !isOpen }))}
              aria-expanded={isOpen}
              className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left text-[13px] text-muted hover:text-text"
            >
              <span className="flex-1">{g.cat}</span>
              <span className="text-xs">{g.apps.length}</span>
              <ChevronDown className={cn('size-3.5 transition-transform', !isOpen && '-rotate-90')} />
            </button>
            {isOpen && (
              <ul className="mb-1">
                {g.apps.map((a) => {
                  const url = appUrl(a)
                  return (
                    <li key={a.id}>
                      {url ? (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={onNavigate}
                          className="group flex items-center gap-2.5 rounded-md py-1.5 pr-2 pl-5 text-sm hover:bg-surface-2"
                        >
                          <StatusDot status={a.status} />
                          <span className="flex-1 truncate">{a.name}</span>
                          <ExternalLink className="size-3.5 text-muted opacity-0 group-hover:opacity-100" aria-hidden />
                        </a>
                      ) : (
                        <span className="flex items-center gap-2.5 py-1.5 pr-2 pl-5 text-sm text-muted">
                          <StatusDot status={a.status} />
                          <span className="flex-1 truncate">{a.name}</span>
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

const masterTitle = (user: string) => `Signed in as ${user}, the master: you manage the whole server`

/** Atelier's menu, under swizdash's name: a band across it when the master is signed in. Another user sees none. */
function MasterBand() {
  const meta = useMeta()
  if (!meta.data?.admin) return null
  return (
    <div
      title={masterTitle(meta.data.user)}
      className="mb-3 flex h-9 items-center gap-2 border-y border-warn/25 bg-warn/10 px-5 text-sm font-semibold text-warn"
    >
      <Crown className="size-4" aria-hidden />
      Master <span className="font-medium text-muted">full access</span>
    </div>
  )
}

/** Mosaïque's top bar has no room for the band: a badge, its icon alone on a phone (the word is read out) */
function MasterBadge() {
  const meta = useMeta()
  if (!meta.data?.admin) return null
  return (
    // as tall as the search box beside it
    <span
      title={masterTitle(meta.data.user)}
      className="inline-flex h-9 shrink-0 items-center gap-2 rounded-lg bg-warn/10 px-3.5 text-sm font-semibold text-warn ring-1 ring-warn/25 ring-inset"
    >
      <Crown className="size-4" aria-hidden />
      <span className="sr-only sm:not-sr-only">Master</span>
    </span>
  )
}

/**
 * `q` lives in Shell: a layout switch replaces the header, and the text typed must stay.
 * The ARIA combobox pattern: focus stays in the field, Up and Down move the selection, Enter opens it.
 */
function SearchBox({ q, setQ }: { q: string; setQ: (q: string) => void }) {
  const apps = useApps()
  const id = useId()
  const [active, setActive] = useState(0)
  // only apps with an address: one without would be a link that does nothing
  const hits = q.trim()
    ? listedApps(apps.data?.apps ?? [])
        .filter((a) => appUrl(a) && a.name.toLowerCase().includes(q.trim().toLowerCase()))
        .slice(0, 6)
    : []
  const sel = Math.min(active, hits.length - 1)
  const open = (i: number) => {
    const u = hits[i] && appUrl(hits[i])
    if (u) window.open(u, '_blank', 'noreferrer')
  }
  return (
    <div className="relative w-full max-w-sm min-w-0">
      <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <input
        value={q}
        onChange={(e) => (setQ(e.target.value), setActive(0))}
        onKeyDown={(e) => {
          // an input method uses Enter and the arrows to pick its own candidates
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') setQ('')
          if (e.key === 'Enter') open(sel)
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) {
            e.preventDefault()
            setActive((sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length)
          }
        }}
        placeholder="Open an app…"
        aria-label="Open an app"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={hits.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={hits.length ? `${id}-${sel}` : undefined}
        className="h-9 w-full rounded-lg border border-line bg-surface-2/60 pr-3 pl-9 text-sm placeholder:text-muted focus:border-accent/60 focus:outline-none"
      />
      {hits.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label="Apps"
          className="absolute top-11 right-0 left-0 z-30 rounded-lg border border-line bg-surface p-1 shadow-xl"
        >
          {hits.map((a, i) => (
            <li key={a.id} id={`${id}-${i}`} role="option" aria-selected={i === sel}>
              {/* the field keeps the keyboard focus: the link is for the mouse */}
              <a
                href={appUrl(a) ?? undefined}
                target="_blank"
                rel="noreferrer"
                tabIndex={-1}
                onClick={() => setQ('')}
                onMouseEnter={() => setActive(i)}
                className={cn('flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm', i === sel && 'bg-surface-2')}
              >
                <StatusDot status={a.status} />
                <span className="flex-1">{a.name}</span>
                <span className="text-xs text-muted">{a.category}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// Tailwind's lg breakpoint: from there the menu is a sidebar, below it a drawer, and the header has room for the live usage
const wideQuery = '(min-width: 64rem)'

/** the menu's pages, with a count of what needs a look; System and Updates are the admin's */
function usePages() {
  const attention = useAttention()
  const downloads = useDownloads()
  const admin = useAdmin()
  const active = (downloads.data ?? []).reduce((a, d) => a + d.active, 0)
  const pages = [
    { to: '/', label: 'Home', icon: House, count: 0, tone: '', what: '' },
    {
      to: '/system',
      label: 'System',
      icon: Server,
      count: attention.system,
      tone: attention.fullDisks.some((d) => d.percent >= DISK_CRITICAL) ? 'bg-danger/15 text-danger' : 'bg-warn/15 text-warn',
      what: 'to look at',
    },
    {
      to: attention.failed.length ? '/apps?show=stopped' : '/apps',
      label: 'Apps',
      icon: LayoutGrid,
      count: attention.failed.length,
      tone: 'bg-danger/15 text-danger',
      what: 'failed',
    },
    { to: '/updates', label: 'Updates', icon: CircleArrowUp, count: attention.updates, tone: 'bg-warn/15 text-warn', what: 'pending' },
    { to: '/downloads', label: 'Downloads', icon: Download, count: active, tone: 'bg-surface-2 text-muted', what: 'active' },
  ]
  return admin ? pages : pages.filter((p) => p.to !== '/system' && p.to !== '/updates')
}

function Count({ page }: { page: ReturnType<typeof usePages>[number] }) {
  return page.count ? (
    <span className={cn('ml-auto rounded-md px-1.5 text-xs font-semibold', page.tone)}>
      {page.count}
      <span className="sr-only"> {page.what}</span>
    </span>
  ) : null
}

/**
 * Both layouts keep the page at the same place in the tree, so a layout switch keeps its local state (search text,
 * unfolded app): only the menu and the header change. The theme menu's open state and the header search live here for the same reason.
 */
export function Shell({ children }: { children: ReactNode }) {
  const mosaique = useLayout() === 'mosaique'
  const [themeOpen, setThemeOpen] = useState(false)
  const picker = <ThemePicker open={themeOpen} onOpenChange={setThemeOpen} />
  const [q, setQ] = useState('')
  const search = <SearchBox q={q} setQ={setQ} />
  // Atelier's drawer, below the lg width
  const [nav, setNav] = useState(false)
  const wide = useMedia(wideQuery)
  const drawer = !mosaique && nav && !wide
  const { pathname } = useLocation()
  // a wider window, another page (the browser's Back button too) or another layout closes the drawer
  const [seen, setSeen] = useState({ wide, pathname, mosaique })
  if (seen.wide !== wide || seen.pathname !== pathname || seen.mosaique !== mosaique) {
    setSeen({ wide, pathname, mosaique })
    setNav(false)
  }
  const openNav = useRef<HTMLButtonElement>(null)
  const closeNav = useRef<HTMLButtonElement>(null)

  // the phone menu behaves like a dialog: focus goes in, Escape closes it, focus comes back
  useEffect(() => {
    if (!drawer) return
    closeNav.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && setNav(false)
    document.addEventListener('keydown', onKey)
    const opener = openNav.current
    return () => {
      document.removeEventListener('keydown', onKey)
      opener?.focus()
    }
  }, [drawer])

  return (
    <div className={cn('min-h-screen', !mosaique && 'flex')}>
      {!mosaique && <SideMenu open={nav} wide={wide} drawer={drawer} onClose={() => setNav(false)} closeRef={closeNav} />}
      {!mosaique && nav && <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={() => setNav(false)} />}
      <div className={cn(!mosaique && 'min-w-0 flex-1')} inert={drawer}>
        {mosaique ? (
          <TopBar picker={picker} search={search} />
        ) : (
          <header className="glass frost sticky top-0 z-20 flex h-16 items-center gap-4 border-b px-4 sm:px-6">
            <button ref={openNav} className="lg:hidden" onClick={() => setNav(true)} aria-label="Open menu" aria-expanded={nav} aria-controls="sidebar">
              <MenuIcon className="size-5" />
            </button>
            {search}
            <div className="ml-auto flex items-center gap-4">
              {wide && <LiveStrip />}
              {picker}
            </div>
          </header>
        )}
        <main className={cn('mx-auto w-full px-4 py-6 sm:px-6 lg:py-8', mosaique ? 'max-w-[1600px]' : 'max-w-[1400px]')}>{children}</main>
      </div>
    </div>
  )
}

/** Mosaïque's header, with the menu in it. Below the lg width the menu shows icons only, and on a phone the search moves to a second row. */
function TopBar({ picker, search }: { picker: ReactNode; search: ReactNode }) {
  const pages = usePages()
  const meta = useMeta()
  // Tailwind's 2xl breakpoint
  const live = useMedia('(min-width: 96rem)')
  const link = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      isActive ? 'bg-surface-2 text-text shadow-[inset_0_1px_0_var(--hi)]' : 'text-muted hover:bg-surface-2/60 hover:text-text',
    )
  return (
    <header className="glass frost sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-6 md:h-16 md:flex-nowrap md:py-0">
      {/* the sidebar's "Signed in as" line, which Mosaïque has no room for */}
      <img
        src="/favicon.svg"
        alt=""
        className="size-7 shrink-0"
        title={meta.data ? `Signed in as ${meta.data.user}, version ${meta.data.version}` : undefined}
      />
      <span className="hidden text-lg font-bold tracking-tight lg:inline">swizdash</span>
      <MasterBadge />
      {/* the Master badge already sets the menu apart from the name: no extra margin after it */}
      <nav aria-label="Main" className={cn('flex min-w-0 flex-1 gap-1 overflow-x-auto', !meta.data?.admin && 'lg:ml-4')}>
        {pages.map((p) => (
          <NavLink key={p.to} to={p.to} end={p.to === '/'} className={link} title={p.label}>
            <p.icon className="size-4" aria-hidden />
            <span className="sr-only lg:not-sr-only">{p.label}</span>
            <Count page={p} />
          </NavLink>
        ))}
      </nav>
      <div className="order-last w-full md:order-none md:w-56 md:shrink xl:w-64">{search}</div>
      {live && <LiveStrip />}
      {picker}
    </header>
  )
}

/** Atelier's menu on the left, a drawer below the lg width, with the installed apps to open. */
function SideMenu({
  open,
  wide,
  drawer,
  onClose,
  closeRef,
}: {
  open: boolean
  wide: boolean
  drawer: boolean
  onClose: () => void
  closeRef: RefObject<HTMLButtonElement | null>
}) {
  const meta = useMeta()
  const pages = usePages()
  const link = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      isActive ? 'bg-accent/12 text-accent' : 'text-muted hover:bg-surface-2 hover:text-text',
    )
  return (
    <aside
      id="sidebar"
      role={drawer ? 'dialog' : undefined}
      aria-modal={drawer || undefined}
      aria-label={drawer ? 'Menu' : undefined}
      // closed off screen, the drawer also leaves the keyboard order and screen readers
      inert={!open && !wide}
      className={cn(
        'glass frost fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r transition-transform lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <div className="flex h-16 items-center gap-2.5 px-5">
        <img src="/favicon.svg" alt="" className="size-7" />
        <span className="text-lg font-bold tracking-tight">swizdash</span>
        <button ref={closeRef} className="ml-auto lg:hidden" onClick={onClose} aria-label="Close menu">
          <X className="size-5 text-muted" />
        </button>
      </div>
      <MasterBand />
      <nav className="flex-1 overflow-y-auto px-3 pb-6">
        {pages.map((p) => (
          <NavLink key={p.to} to={p.to} end={p.to === '/'} className={link} onClick={onClose}>
            <p.icon className="size-4" /> {p.label}
            <Count page={p} />
          </NavLink>
        ))}
        <Software onNavigate={onClose} />
      </nav>
      <p className="border-t border-line px-5 py-3 text-xs text-muted">{meta.data ? `Signed in as ${meta.data.user}, version ${meta.data.version}` : ' '}</p>
    </aside>
  )
}
