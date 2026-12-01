import { DEFAULT_TAXONOMY } from '../../constants/domains'
import { useTrustGraphStore } from '../../store/useTrustGraphStore'
import type { Credential, DomainFallbackResolver, DomainId } from '../../types/trust'
import { domainSimilarity, resolveDomain } from '../domains'
import { rankClaims } from '../trust'
import { say } from './router'

export const NO_SOURCE = "I don't have a trusted source on that."

const CRED_LABEL: Record<Credential, string> = {
  rct: 'randomized trial',
  'meta-analysis': 'meta-analysis',
  'expert-opinion': 'expert opinion',
  anecdote: 'anecdote',
  'social-post': 'social post',
}

/** Tiny keyword fallback so everyday words reach a taxonomy domain. Never invents a source. */
const KEYWORDS: [RegExp, DomainId][] = [
  [/\b(sleep|diet|exercise|vitamins?|protein|caffeine|workout|supplements?)\b/i, 'health'],
  [/\b(budget|savings?|taxes|stocks?)\b/i, 'finance'],
]
const keywordFallback: DomainFallbackResolver = {
  resolve(text) {
    for (const [re, id] of KEYWORDS) if (re.test(text)) return { domainId: id, confidence: 0.7 } as never
    return null
  },
}

const QUESTION = /^(what|which|who|how|why|is|are|does|do|should|can)\b|\?\s*$/i

export function looksFactual(text: string): boolean {
  return QUESTION.test(text.trim())
}

export function topicDomain(text: string): DomainId | null {
  const words = text.toLowerCase().replace(/[^a-z0-9/ -]/g, ' ').split(/\s+/).filter(Boolean)
  const grams = [...words.flatMap((w, i) => [words.slice(i, i + 2).join(' '), w])]
  for (const g of grams) {
    const r = resolveDomain(g)
    if (r.domainId) return r.domainId
  }
  const r = resolveDomain(text, DEFAULT_TAXONOMY, keywordFallback)
  return r.domainId
}

const confLabel = (c: number) => (c >= 0.7 ? 'high' : c >= 0.4 ? 'moderate' : 'low')

/** Returns an answer built from a consulted claim, or null when none applies. */
export function trustedAnswer(text: string): { text: string; basis: string } | null {
  const target = topicDomain(text)
  if (!target) return null
  const st = useTrustGraphStore.getState()
  const related = Object.values(st.claims).filter((c) => c.domains.some((d) => domainSimilarity(target, d) > 0))
  if (related.length === 0) return null
  const ranked = rankClaims({ people: st.people, edges: st.edges }, related)
  const top = ranked.find((r) => r.consulted && r.trust > 0)
  if (!top) return null
  const claim = st.claims[top.claimId]
  const basis = `${claim.credential ? CRED_LABEL[claim.credential] : 'unrated source'}, ${confLabel(top.confidence)} confidence`
  let note = ''
  if (top.overlay === 'high-credibility-off-team') note = ' Note: strong evidence, low alignment with you.'
  else if (top.overlay === 'on-team-weak') note = ' Note: aligned with you, weak evidence.'
  const head = `Strongest source: ${basis}.${note} `
  const room = 280 - head.length
  const body = claim.text.length > room ? claim.text.slice(0, Math.max(0, room - 1)).trimEnd() + '…' : claim.text
  return { text: say(head + body), basis }
}
