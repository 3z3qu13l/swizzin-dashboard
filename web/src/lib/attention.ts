import { isRunning, listedApps } from './apps'
import { useAppUpdates, useApps, useSoftwareUpdates, useUpdates } from './queries'

/** What needs a look, shared by the Home page and the menu counters. */
export function useAttention() {
  const apps = useApps()
  const appUpdates = useAppUpdates()
  const software = useSoftwareUpdates()
  const packages = useUpdates()
  const installed = listedApps(apps.data?.apps ?? [])
  // "X of Y apps are running" counts the apps that run something: not ruTorrent or a directory listing
  const services = installed.filter((a) => a.status !== 'none')
  const failed = installed.filter((a) => a.status === 'failed')
  const apps2update = (appUpdates.data ?? []).filter((u) => u.state === 'update').length
  const self = (software.data ?? []).filter((s) => s.state === 'update').length
  const pkgs = packages.data?.packages.length ?? 0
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
  }
}
