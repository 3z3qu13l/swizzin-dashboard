import { isRunning, listedApps } from './apps'
import { useAppUpdates, useApps, useSmart, useSoftwareUpdates, useSummary, useUpdates } from './queries'

/** a disk is almost full from 90% used, and critical from 95% */
export const DISK_WARN = 90
export const DISK_CRITICAL = 95

/** What needs a look, shared by the Home page and the menu counters. */
export function useAttention() {
  const apps = useApps()
  const appUpdates = useAppUpdates()
  const software = useSoftwareUpdates()
  const packages = useUpdates()
  const summary = useSummary()
  const smart = useSmart()
  const installed = listedApps(apps.data?.apps ?? [])
  // "X of Y apps are running" counts the apps that run something: not ruTorrent or a directory listing
  const services = installed.filter((a) => a.status !== 'none')
  const failed = installed.filter((a) => a.status === 'failed')
  const apps2update = (appUpdates.data ?? []).filter((u) => u.state === 'update').length
  const self = (software.data ?? []).filter((s) => s.state === 'update').length
  const pkgs = packages.data?.packages.length ?? 0
  const reboot = summary.data?.reboot ?? null
  const fullDisks = (summary.data?.disks ?? []).filter((d) => d.percent >= DISK_WARN)
  const raid = (summary.data?.raid ?? []).filter((r) => r.health === 'degraded' || r.health === 'inactive' || r.health === 'rebuilding')
  const failingDisks = (smart.data?.disks ?? []).filter((d) => d.passed === false)
  const wornDisks = (smart.data?.disks ?? []).filter((d) => d.passed !== false && d.reallocated)
  const memoryErrors = summary.data?.memoryErrors ?? 0
  return {
    loaded: !!apps.data,
    checked: !!(apps.data && appUpdates.data && software.data && packages.data && summary.data && smart.data),
    // without apt's lists, no pending package is no news
    failedCheck: !!(packages.data?.checkedAt === null || apps.error || appUpdates.error || software.error || packages.error || summary.error || smart.error),
    installed: services.length,
    running: services.filter(isRunning).length,
    failed,
    apps2update,
    self,
    pkgs,
    updates: apps2update + self + pkgs,
    reboot: reboot?.required ? reboot : null,
    fullDisks,
    raid,
    failingDisks,
    wornDisks,
    memoryErrors,
    /** the System menu's counter, and whether one of them is critical */
    system: (reboot?.required ? 1 : 0) + fullDisks.length + raid.length + failingDisks.length + wornDisks.length + (memoryErrors ? 1 : 0),
    systemDanger:
      fullDisks.some((d) => d.percent >= DISK_CRITICAL) || raid.some((r) => r.health !== 'rebuilding') || failingDisks.length > 0 || memoryErrors > 0,
  }
}
