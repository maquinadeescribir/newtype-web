import { useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { SEED_POSTS, SEED_TRENDING } from '../data/community'
import { VetCheckPanelBody, VetRow } from './VetCheck'
import { VET_DIRECTORY } from '../data/vetDirectory'
import type { CommunityVariant, Platform } from '../types'

const TABS: { key: CommunityVariant; label: string }[] = [
  { key: 'directory', label: 'Directory' },
  { key: 'following', label: 'Following' },
  { key: 'watchout', label: 'Watch out' },
  { key: 'trending', label: 'Trending' },
]

const PLATFORMS: Platform[] = ['instagram', 'facebook', 'tiktok', 'youtube', 'web', 'other']

export default function CommunityPanel({ initialTab }: { initialTab: CommunityVariant }) {
  const [tab, setTab] = useState<CommunityVariant>(initialTab)
  const setActivePanel = useAppStore((s) => s.setActivePanel)

  const close = () => setActivePanel(null)

  return (
    <>
      <div className="overlay" onClick={close} />
      <div className="com-panel">
        <div className="com-panel-head">
          <div className="com-tabs">
            {TABS.map((t) => (
              <button
                key={t.key}
                className={`com-tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <button className="icon-btn com-close" onClick={close} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="com-panel-body">
          {tab === 'directory' && <VetCheckPanelBody />}
          {tab === 'following' && <HandleList kind="following" />}
          {tab === 'watchout' && <HandleList kind="watchout" />}
          {tab === 'trending' && (
            <>
              <div className="com-sub">Most viral items + your latest saved posts.</div>
              <div className="com-cards">
                {SEED_TRENDING.map((t, idx) => (
                  <div key={idx} className="com-card">
                    <div className="com-card-title">{t.title}</div>
                    <div className="com-card-meta">
                      {t.platform} · <b>{t.reach}</b>
                    </div>
                    <div className="com-card-note">{t.note}</div>
                  </div>
                ))}
              </div>
              <div className="com-section-label">Latest saved posts</div>
              <PostList posts={SEED_POSTS.slice(0, 12)} />
            </>
          )}
        </div>
      </div>
    </>
  )
}

function HandleList({ kind }: { kind: 'following' | 'watchout' }) {
  const handles = useAppStore((s) => (kind === 'following' ? s.vetFollowing : s.vetWatching))
  const entries = handles.map((h) => ({
    h,
    e: VET_DIRECTORY.find((x) => x.handle.trim().replace(/^@/, '').toLowerCase() === h),
  }))

  return (
    <>
      <div className="com-sub">
        {entries.length} {kind === 'following' ? 'followed' : 'flagged'}.
      </div>
      {entries.length === 0 ? (
        <div className="com-empty-big">
          {kind === 'following'
            ? 'No accounts followed yet — tap ☆ in the Directory.'
            : 'Nothing flagged yet — tap 🚩 in the Directory.'}
        </div>
      ) : (
        <div className="vet-results">
          {entries.map(({ h, e }) =>
            e ? (
              <VetRow key={h} e={e} />
            ) : (
              <div key={h} className="vet-row">
                <span className="vet-name">@{h}</span>
                <div className="com-hint">not in directory</div>
              </div>
            ),
          )}
        </div>
      )}
    </>
  )
}

function PostList({ posts }: { posts: { ownerHandle: string; ownerName: string; caption: string; url?: string; savedAt: number }[] }) {
  return (
    <div className="com-posts">
      {posts.map((p) => (
        <a key={p.url || p.savedAt} className="com-post-card" href={p.url} target="_blank" rel="noreferrer">
          <div className="com-post-head">
            <span className="com-owner">@{p.ownerHandle}</span>
            {p.ownerName && <span className="com-post-name">{p.ownerName}</span>}
          </div>
          <div className="com-post-caption">{p.caption}</div>
        </a>
      ))}
    </div>
  )
}

function AddInfluencerModal({ onDone }: { onDone: () => void }) {
  const addInfluencer = useAppStore((s) => s.addInfluencer)
  const [handle, setHandle] = useState('')
  const [name, setName] = useState('')
  const [platform, setPlatform] = useState<Platform>('instagram')
  const [focus, setFocus] = useState('')

  function save() {
    const h = handle.trim()
    if (!h) return
    addInfluencer({
      handle: h.startsWith('@') ? h.slice(1) : h,
      name: name.trim() || h,
      platform,
      focus: focus.trim(),
      flags: [],
    })
    onDone()
  }

  return (
    <div className="overlay">
      <div className="overlay-card">
        <div className="overlay-title">Add account</div>
        <div className="field">
          <label>Handle / username</label>
          <input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@handle" autoFocus />
        </div>
        <div className="field">
          <label>Name (optional)</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" />
        </div>
        <div className="field">
          <label>Platform</label>
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as Platform)}
            style={{ width: '100%', background: 'var(--surface-raised)', color: 'var(--text)', border: '1px solid var(--border-strong)', borderRadius: 9, padding: '10px 12px', fontSize: 14 }}
          >
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Focus (optional)</label>
          <input value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. ADHD research, autism advocacy" />
        </div>
        <div className="overlay-actions" style={{ flexDirection: 'row' }}>
          <button className="btn btn-primary" onClick={save} disabled={!handle.trim()}>
            Add
          </button>
          <button className="btn btn-ghost" onClick={onDone}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  )
}
