import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { get, post, type AppRow, type Backup } from '@/lib/api'
import { bytes } from '@/lib/format'
import { ConfirmActions, Dialog } from './ui'

/** Asks before box installs or removes an app, then starts the job. */
export function JobConfirm({
  app,
  kind,
  onClose,
  onStarted,
}: {
  app: AppRow | null
  kind: 'install' | 'remove'
  onClose: () => void
  onStarted: (id: string, name: string) => void
}) {
  const qc = useQueryClient()
  const m = useMutation({
    mutationFn: () => post<{ id: string }>('/api/jobs', { kind, app: app!.id }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['jobs'] })
      onStarted(r.id, app!.name)
      onClose()
    },
  })
  const backups = useQuery({ queryKey: ['backups'], queryFn: () => get<Backup[]>('/api/backups'), enabled: kind === 'remove' && !!app })
  if (!app) return null
  const mine = (backups.data ?? []).filter((b) => new RegExp(`^${app.id}-\\d{8}-\\d{6}\\.`).test(b.name))
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={kind === 'install' ? `Install ${app.name}?` : `Remove ${app.name}?`}
      description={
        kind === 'install'
          ? `box installs ${app.name} with its default settings. It can take a few minutes, and over an hour for an app built on the server (rTorrent, qBittorrent).`
          : `box removes ${app.name} from the server. Depending on the app, its settings may be deleted too.`
      }
    >
      {kind === 'remove' && (
        <div className="space-y-2 text-sm">
          {app.backup ? (
            <p>
              Its settings are saved first to <code className="font-mono text-xs">/var/backups/swizdash</code>, for every user who has them, readable by root
              only and never deleted by the page. The app is stopped while they are copied. If the backup fails or they are over 2 GB, nothing is removed. The
              job's log gives the command to restore them.
            </p>
          ) : (
            <p className="text-warn">The page does not know where {app.name} keeps its settings: nothing is saved before box removes it.</p>
          )}
          {mine.length > 0 && (
            <p className="text-muted">
              {mine.length} earlier backup{mine.length === 1 ? '' : 's'} of {app.name} there, {bytes(mine.reduce((s, b) => s + b.size, 0))} in all.
            </p>
          )}
          {app.usedBy.length > 0 && <p className="text-warn">Stops working without it: {app.usedBy.join(', ')}.</p>}
        </div>
      )}
      <ConfirmActions
        error={m.error}
        busy={m.isPending}
        label={kind === 'install' ? `Install ${app.name}` : `Remove ${app.name}`}
        variant={kind === 'install' ? 'primary' : 'danger'}
        onCancel={onClose}
        onConfirm={() => m.mutate()}
      />
    </Dialog>
  )
}
