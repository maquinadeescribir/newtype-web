import { useAppStore } from '../../../store/useAppStore'
import type { Check, Match, Slots } from '../types'
import type { Norm } from '../normalize'

export const st = () => useAppStore.getState()

export function pat(n: Norm, re: RegExp, score: number, slots?: (m: RegExpExecArray) => Slots): Match | null {
  const m = re.exec(n.clean)
  if (!m) return null
  return { score, slots: slots ? slots(m) : {} }
}

export function lev(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[])
  for (let j = 1; j <= b.length; j++) dp[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return dp[a.length][b.length]
}

const STOP = new Set(['the', 'a', 'an', 'my', 'of', 'to', 'please', 'one', 'me', 'it', 'that', 'this', 'for'])

function toks(s: string): string[] {
  return s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t && !STOP.has(t))
}

/** 0..1: share of query tokens that fuzzy-match a token of the name. */
export function nameScore(query: string, name: string): number {
  const q = toks(query)
  const nt = toks(name)
  if (!q.length || !nt.length) return 0
  let hit = 0
  for (const t of q) {
    if (nt.some((x) => x === t || (t.length >= 3 && x.startsWith(t)) || (t.length >= 4 && lev(t, x) <= 1) || (t.length >= 7 && lev(t, x) <= 2)))
      hit++
  }
  return hit / q.length
}

export function findByName<T>(query: string, items: T[], nameOf: (t: T) => string): T[] {
  const scored = items.map((it) => ({ it, s: nameScore(query, nameOf(it)) })).filter((x) => x.s >= 0.99)
  return scored.map((x) => x.it)
}

export function cleanLabel(s: string, max = 60): string {
  return s
    .replace(/\b(please|now|for me|thanks|thank you)\s*$/i, '')
    .replace(/^[\s:'"-]+|[\s:'"-]+$/g, '')
    .slice(0, max)
    .trim()
}

export const fail = (reply: string): Check => ({ ok: false, reply })
export const okc = (slots: Slots, confirm?: string): Check => ({ ok: true, slots, confirm })

export function fmtMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
