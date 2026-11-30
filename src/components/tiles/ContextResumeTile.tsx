import { useAppStore } from '../../store/useAppStore'
import { formatRelative } from '../../lib/util'
import { useSelfContext } from '../../hooks/useSelfContext'

export default function ContextResumeTile() {
  const lastActivity = useAppStore((s) => s.lastActivity)
  const lastActivityAt = useAppStore((s) => s.lastActivityAt)
  const speak = useAppStore((s) => s.speak)
  const self = useSelfContext()

  function resume() {
    // Q4 "what was I doing?": last activity (with relative time) first, else newest log entry.
    const last = self.was.entries[0]
    const when = self.was.lastActivityAt ? ` (${formatRelative(self.was.lastActivityAt)})` : ''
    const msg = self.was.lastActivity
      ? `Back. Last session: ${self.was.lastActivity}${when}.`
      : last
        ? `Back. Last thing I logged: ${last.text} (${formatRelative(last.at)}).`
        : 'No past session on record. What are we working on?'
    speak(msg)
  }

  return (
    <div className="tile-body context-tile-body">
      <div className="context-label">Last session</div>
      <div className="context-value">{lastActivity || '—'}</div>
      <div className="context-time">{lastActivityAt ? formatRelative(lastActivityAt) : ''}</div>
      <button className="btn btn-ghost btn-sm" onClick={resume}>
        What was I doing?
      </button>
    </div>
  )
}
