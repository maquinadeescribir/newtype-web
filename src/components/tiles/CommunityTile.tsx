import { useAppStore } from '../../store/useAppStore'
import { SEED_POSTS } from '../../data/community'
import { VET_DIRECTORY } from '../../data/vetDirectory'
import type { CommunityVariant } from '../../types'

// One tile, four flavours. Each opens the full Community panel to its matching tab.
export default function CommunityTile({ variant }: { variant: CommunityVariant }) {
  const setActivePanel = useAppStore((s) => s.setActivePanel)
  const vetFollowing = useAppStore((s) => s.vetFollowing)
  const vetWatching = useAppStore((s) => s.vetWatching)

  const open = () => setActivePanel(`community:${variant}`)

  return (
    <button className="tile-body com-tile-body" onClick={open} aria-label={`Open ${variant}`}>
      {variant === 'directory' && (
        <>
          <div className="com-stat">
            <b>{VET_DIRECTORY.length}</b> accounts
          </div>
          <div className="com-hint">{vetFollowing.length} following</div>
          <div className="com-more">open directory ▸</div>
        </>
      )}
      {variant === 'trending' && (
        <div className="com-list">
          {SEED_POSTS.slice(0, 2).map((p) => (
            <div key={p.url || p.savedAt} className="com-post">
              <span className="com-owner">@{p.ownerHandle}</span>
              <span className="com-caption">{p.caption}</span>
            </div>
          ))}
        </div>
      )}
      {variant === 'following' &&
        (vetFollowing.length === 0 ? (
          <div className="com-empty">Follow accounts in the Directory to see them here.</div>
        ) : (
          <div className="com-list">
            {vetFollowing.slice(0, 2).map((h) => (
              <div key={h} className="com-post">
                <span className="com-owner">@{h}</span>
              </div>
            ))}
          </div>
        ))}
      {variant === 'watchout' && (
        <>
          <div className="com-stat com-warn">
            <b>{vetWatching.length}</b> flagged
          </div>
          <div className="com-hint">{vetWatching.slice(0, 2).join(' · ')}</div>
          <div className="com-more">review ▸</div>
        </>
      )}
    </button>
  )
}
