import { isRunning, listedApps } from './apps'
import { useAppUpdates, useApps, useSoftwareUpdates, useSummary, useUpdates } from './queries'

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
  const installed = listedApps(apps.data?.apps ?? [])
  // "X of Y apps are running" counts the apps that run something: not ruTorrent or a directory listing
  const services = installed.filter((a) => a.status !== 'none')
  const failed = installed.filter((a) => a.status === 'failed')
  const apps2update = (appUpdates.data ?? []).filter((u) => u.state === 'update').length
  const self = (software.data ?? []).filter((s) => s.state === 'update').length
  const pkgs = packages.data?.packages.length ?? 0
  const reboot = summary.data?.reboot ?? null
  const fullDisks = (summary.data?.disks ?? []).filter((d) => d.percent >= DISK_WARN)
  return {
    loaded: !!apps.data,
    checked: !!(apps.data && appUpdates.data && software.data && packages.data),
    failedCheck: !!(apps.error || appUpdates.error || software.error || packages.error),
    installed: services.length,
    running: services.filter(isRunning).length,
    failed,
    apps2update,
    self,
    pkgs,
    updates: apps2update + self + pkgs,
    reboot: reboot?.required ? reboot : null,
    fullDisks,
    /** the System menu's counter */
    system: (reboot?.required ? 1 : 0) + fullDisks.length,
  }
}
