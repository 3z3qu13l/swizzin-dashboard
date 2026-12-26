import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { serverTime } from '@/lib/api'
import { useApps, useRunningJob } from '@/lib/queries'
import { ago } from '@/lib/format'
import { JobDialog } from './JobDialog'

/** The install or removal box is running, with its progress one click away: Install and Remove wait for it. */
export function RunningJob() {
  // kept apart from the running job: the window stays to show how it ended
  const [followed, setFollowed] = useState<{ id: string; name: string } | null>(null)
  const running = useRunningJob()
  const apps = useApps()
  const qc = useQueryClient()
  const last = useRef<string | undefined>(undefined)
  // a job ended, its window open or not: the apps to update are no longer the same
  useEffect(() => {
    if (last.current && last.current !== running?.id) void qc.invalidateQueries({ queryKey: ['updates', 'apps'] })
    last.current = running?.id
  }, [running?.id, qc])
  const name = apps.data?.apps.find((a) => a.id === running?.app)?.name ?? running?.app ?? ''
  return (
    <>
      {running && (
        <button
          type="button"
          onClick={() => setFollowed({ id: running.id, name })}
          className="flex w-full items-center gap-3 rounded-lg border border-info/30 bg-info/10 px-4 py-2.5 text-left text-sm"
        >
          <span className="size-2 animate-pulse rounded-full bg-info" />
          box is {running.kind === 'install' ? 'installing' : 'removing'} {name}, started {ago(serverTime(running.startedAt))}. Install and Remove wait for it.
          Show progress
        </button>
      )}
      <JobDialog id={followed?.id ?? null} name={followed?.name ?? ''} onClose={() => setFollowed(null)} />
    </>
  )
}
