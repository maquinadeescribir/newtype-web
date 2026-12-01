import { TILE_META, type TileType } from '../../../types'
import { buildSelfContext, renderMonologue } from '../../self'
import type { Intent } from '../types'
import { cleanLabel, pat, st } from './util'

/** Tile types the chat only acknowledges (no local executor yet). Declared, not silently ignored. */
export const MOCK_TILES: TileType[] = [
  'ahh', 'breathing', 'stretch', 'read', 'quicktask', 'briefing', 'impact', 'notes', 'mood', 'focus',
  'nextevent', 'weather', 'solarpunky', 'securityosint',
]

/** Tiles that open a full panel through setActivePanel. */
export const PANEL_TILES: Partial<Record<TileType, string>> = {
  news: 'news', activity: 'activity', hyperfixation: 'hyperfixation', resources: 'resources', goodthings: 'goodthings',
  daysummary: 'daysummary', stim: 'stim', gooddeeds: 'gooddeeds', bodyscan: 'bodyscan', food: 'food', weight: 'weight',
  ayudame: 'ayudame', edc: 'edc', env: 'env', directory: 'community:directory', trending: 'community:trending',
  following: 'community:following', watchout: 'community:watchout',
}

/** Words the user may say for a tile. Always includes the label. */
const SAY: Partial<Record<TileType, string[]>> = {
  daysummary: ['day summary', 'day recap', 'recap', 'summary'], gooddeeds: ['good deeds', 'do good', 'deeds'],
  goodthings: ['good things'], bodyscan: ['body scan'], env: ['environment', 'sensory'], edc: ['edc', 'fidgets'],
  food: ['food', 'food log', 'meals'], hyperfixation: ['hyperfixation'], watchout: ['watch out', 'watchout'],
  securityosint: ['osint', 'security'], solarpunky: ['solarpunk'], nextevent: ['next event'], quicktask: ['quick task'],
  ahh: ['ahh'], impact: ['impact log', 'impact'], mood: ['mood'], weather: ['weather'], notes: ['notes'],
  breathing: ['breathing', 'breathe'], stretch: ['stretch'], read: ['read break', 'reading'], briefing: ['briefing'],
  focus: ['focus mode', 'focus'],
}
const phrases = (t: TileType) => [...(SAY[t] ?? []), TILE_META[t].label.toLowerCase()]
const OPEN = /^(?:please\s+)?(?:open|show|go to|pull up|launch|start)\s+(?:the\s+|my\s+)?(.+?)(?:\s+(?:tile|panel|log|page))?$/i

function tileFor(q: string, from: TileType[]): TileType | null {
  const c = q.toLowerCase().trim()
  const hits = from.filter((t) => phrases(t).some((p) => c === p || c === `${p}s`))
  return hits.length === 1 ? hits[0] : null
}

export const coreIntents: Intent[] = [
  {
    id: 'help',
    tiles: [],
    examples: ['help', 'what can you do', 'what can I say'],
    match: (n) => pat(n, /^(help|what can (you|i) (do|say)|commands)$/i, 0.95),
    run: () =>
      'Say things like "start a 25 minute timer called report draft", "drink water", "took my vitamin", "open the food log", "what was I doing?". Say undo to revert.',
  },
  {
    id: 'nav.open',
    tiles: Object.keys(PANEL_TILES) as TileType[],
    examples: ['open the food log', 'show news', 'open day recap', 'go to the directory', 'open resources'],
    match: (n) => {
      const m = OPEN.exec(n.clean)
      if (!m) return null
      const t = tileFor(m[1], Object.keys(PANEL_TILES) as TileType[])
      return t ? { score: 0.9, slots: { tile: t } } : null
    },
    run: (s) => {
      st().setActivePanel(PANEL_TILES[s.tile as TileType]!)
      return `Opening ${TILE_META[s.tile as TileType].label}.`
    },
  },
  {
    id: 'tile.mock',
    tiles: MOCK_TILES,
    examples: ['open breathing', 'start a stretch break', 'open mood', 'show weather'],
    match: (n) => {
      const m = OPEN.exec(n.clean)
      if (!m) return null
      const t = tileFor(m[1].replace(/^a\s+/, ''), MOCK_TILES)
      return t ? { score: 0.85, slots: { tile: t } } : null
    },
    run: (s) => `${TILE_META[s.tile as TileType].label} isn't available in chat yet. Use the tile.`,
  },
  {
    id: 'context.ask',
    tiles: ['context', 'morning', 'character'],
    examples: ['what was I doing', 'what am I doing', "what's next", 'where was I', 'catch me up'],
    match: (n) => (/^(?:what|where)(?:'s| is| was| am| were)?\s*(?:i|next|going on)?\s*(?:doing|up|next)?\??$/i.test(n.clean) || /\b(?:what (?:was|am) i doing|where was i|catch me up|what'?s next)\b/i.test(n.clean) ? { score: 0.9, slots: {} } : null),
    run: () => {
      const s = st()
      if (!s.log.length && !s.lastActivity) return 'Nothing logged yet.'
      const ctx = buildSelfContext({
        log: s.log, characterState: s.characterState, lastActivity: s.lastActivity, lastActivityAt: s.lastActivityAt,
        dayPart: s.dayPart, goals: s.goals, medications: s.medications, leaveTime: s.leaveTime, timers: s.timers,
      })
      return cleanLabel(renderMonologue(ctx), 280)
    },
  },
  {
    id: 'log.ambiguous',
    tiles: [],
    examples: ['log it', 'add one', 'log that'],
    match: (n) => (/^(?:log|add)\s+(?:it|one|that|this)$/i.test(n.clean) ? { score: 0.85, slots: {}, ask: { prompt: 'Log what? 1) Water 2) Coffee', options: [{ label: 'Water', intentId: 'water.add', slots: { count: 1 } }, { label: 'Coffee', intentId: 'coffee.add', slots: { count: 1 } }] } } : null),
    run: () => 'Log what?',
  },
]
