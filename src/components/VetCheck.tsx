import { useMemo, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { VET_DIRECTORY, type VetEntry } from '../data/vetDirectory'

type Bucket = 'all' | 'genuine' | 'selling' | 'scam' | 'other'

const FILTERS: { id: Bucket; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'genuine', label: '✅ Genuine' },
  { id: 'selling', label: '⚠️ Selling' },
  { id: 'scam', label: '🚫 Scam' },
]

const VET_QUEUE_URL = 'https://saw-proxy.neurospicyass.workers.dev/vetqueue'

export default function VetCheck() {
  const vetQueue = useAppStore((s) => s.vetQueue)
  const setActivePanel = useAppStore((s) => s.setActivePanel)

  return (
    <button className="vet-fab" onClick={() => setActivePanel('community:directory')} aria-label="Creator check">
      <span aria-hidden="true">🔍</span>
      {vetQueue.length > 0 && <span className="vet-fab-badge">{vetQueue.length}</span>}
    </button>
  )
}

export function VetCheckPanelBody() {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Bucket>('all')
  const [uploadState, setUploadState] = useState<'idle' | 'uploading' | 'ok' | 'err'>('idle')
  const vetQueue = useAppStore((s) => s.vetQueue)
  const queueForVetting = useAppStore((s) => s.queueForVetting)
  const removeVetQueue = useAppStore((s) => s.removeVetQueue)
  const clearVetQueue = useAppStore((s) => s.clearVetQueue)

  const q = query.trim().toLowerCase()

  const uploadQueue = async () => {
    if (vetQueue.length === 0 || uploadState === 'uploading') return
    setUploadState('uploading')
    try {
      const res = await fetch(VET_QUEUE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handles: vetQueue.map((v) => v.handle) }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      clearVetQueue()
      setUploadState('ok')
    } catch {
      setUploadState('err')
    }
  }

  const results = useMemo(() => {
    let list = VET_DIRECTORY
    if (filter !== 'all') list = list.filter((e) => e.bucket === filter)
    if (q) {
      list = list.filter(
        (e) =>
          e.handle.toLowerCase().includes(q) ||
          e.name.toLowerCase().includes(q) ||
          e.focus.toLowerCase().includes(q),
      )
    }
    return list
  }, [q, filter])

  const notFound = q.length > 0 && results.length === 0
  const alreadyQueued = q.length > 0 && vetQueue.some((v) => v.handle.toLowerCase() === q.replace(/^@/, ''))

  return (
    <>
      <div className="com-toolbar">
        <input
          className="com-search"
          placeholder="Search a handle or name…"
          value={query}
          autoFocus
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="vet-filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            className={`com-tab${filter === f.id ? ' active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {!q && <div className="com-hint">Type a handle to check it, or browse the list below.</div>}

      {notFound ? (
        <div className="vet-notfound">
          <div className="com-hint">Not in the directory yet — probably not vetted.</div>
          {alreadyQueued ? (
            <div className="com-hint">Already in your queue.</div>
          ) : (
            <button className="btn btn-sm" onClick={() => queueForVetting(q)}>
              + queue for vetting
            </button>
          )}
        </div>
      ) : (
        <div className="vet-results">
          {results.map((e) => (
            <VetRow key={`${e.handle}-${e.link}`} e={e} />
          ))}
        </div>
      )}

      {vetQueue.length > 0 && (
        <div className="vet-queue">
          <div className="com-section-label">Queued for vetting ({vetQueue.length})</div>
          {vetQueue.map((v) => (
            <div key={v.at} className="gt-row">
              <span className="gt-text">@{v.handle}</span>
              <button className="icon-btn" title="Remove" onClick={() => removeVetQueue(v.at)}>
                ✕
              </button>
            </div>
          ))}
          <button className="btn btn-sm" onClick={uploadQueue} disabled={uploadState === 'uploading'}>
            {uploadState === 'uploading' ? 'Uploading…' : '⬆ Upload queue'}
          </button>
        </div>
      )}

      {uploadState !== 'idle' && (
        <div className="com-hint">
          {uploadState === 'uploading'
            ? 'Uploading…'
            : uploadState === 'ok'
              ? '✓ Uploaded for vetting.'
              : '⚠️ Upload failed — check connection and retry.'}
        </div>
      )}
    </>
  )
}

export function VetRow({ e }: { e: VetEntry }) {
  const vetFollowing = useAppStore((s) => s.vetFollowing)
  const vetWatching = useAppStore((s) => s.vetWatching)
  const toggleVetFollow = useAppStore((s) => s.toggleVetFollow)
  const toggleVetWatch = useAppStore((s) => s.toggleVetWatch)
  const h = e.handle.trim().replace(/^@/, '').toLowerCase()
  const following = vetFollowing.includes(h)
  const watching = vetWatching.includes(h)

  return (
    <div className="vet-row">
      <div className="vet-row-head">
        <span className="vet-name">{e.handle}</span>
        {e.name && e.name.toLowerCase() !== e.handle.toLowerCase() && (
          <span className="vet-sub">{e.name}</span>
        )}
        <span className={`vet-badge vet-${e.bucket}`}>{e.verdict || '— unvetted'}</span>
      </div>
      {e.focus && <div className="vet-focus">{e.focus}</div>}
      {e.monetisation && <div className="vet-meta">💰 {e.monetisation}</div>}
      {e.notes && (
        <div className="vet-meta vet-notes" title={e.notes}>
          {e.notes}
        </div>
      )}
      {(e.platform || e.followers) && (
        <div className="vet-meta">📱 {[e.platform, e.followers].filter(Boolean).join(' · ')}</div>
      )}
      <div className="vet-actions">
        <button className={`icon-btn${following ? ' vet-on' : ''}`} title={following ? 'Unfollow' : 'Follow'} onClick={() => toggleVetFollow(e.handle)}>
          {following ? '★' : '☆'}
        </button>
        <button className={`icon-btn${watching ? ' vet-on' : ''}`} title={watching ? 'Unflag' : 'Flag for review'} onClick={() => toggleVetWatch(e.handle)}>
          🚩
        </button>
      </div>
    </div>
  )
}
