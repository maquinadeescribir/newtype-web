import { DEFAULT_TAXONOMY } from '../constants/domains'
import { DOMAIN_SIMILARITY } from '../constants/trust'
import type {
  Domain,
  DomainFallbackResolver,
  DomainId,
  DomainResolution,
} from '../types/trust'

/** Fallback that never matches. The embedding resolver is an interface stub only (Sprint 2). */
export const NOOP_FALLBACK: DomainFallbackResolver = {
  resolve: () => null,
}

const indexCache = new WeakMap<Domain[], Map<DomainId, Domain>>()

function indexOf(taxonomy: Domain[]): Map<DomainId, Domain> {
  let idx = indexCache.get(taxonomy)
  if (!idx) {
    idx = new Map(taxonomy.map((d) => [d.id, d]))
    indexCache.set(taxonomy, idx)
  }
  return idx
}

/** Ancestors of a domain, nearest parent first (excludes self). Cycle-safe. */
export function getAncestors(id: DomainId, taxonomy: Domain[] = DEFAULT_TAXONOMY): DomainId[] {
  const idx = indexOf(taxonomy)
  const out: DomainId[] = []
  const seen = new Set<DomainId>([id])
  let cur = idx.get(id)
  while (cur && cur.parent !== null && !seen.has(cur.parent)) {
    out.push(cur.parent)
    seen.add(cur.parent)
    cur = idx.get(cur.parent)
  }
  return out
}

/** Tree distance (0 same, 1 parent/child, 2 siblings...). Infinity if unrelated or unknown. */
export function domainDistance(a: DomainId, b: DomainId, taxonomy: Domain[] = DEFAULT_TAXONOMY): number {
  if (a === b) return 0
  const idx = indexOf(taxonomy)
  if (!idx.has(a) || !idx.has(b)) return Infinity
  const pathA = [a, ...getAncestors(a, taxonomy)]
  const pathB = [b, ...getAncestors(b, taxonomy)]
  for (let i = 0; i < pathA.length; i++) {
    const j = pathB.indexOf(pathA[i])
    if (j >= 0) return i + j
  }
  return Infinity
}

export function domainSimilarity(a: DomainId, b: DomainId, taxonomy: Domain[] = DEFAULT_TAXONOMY): number {
  const d = domainDistance(a, b, taxonomy)
  if (d === 0) return DOMAIN_SIMILARITY.same
  if (d === 1) return DOMAIN_SIMILARITY.parentChild
  if (d === 2) return DOMAIN_SIMILARITY.sibling
  return DOMAIN_SIMILARITY.unrelated
}

export interface NearestDomain {
  domainId: DomainId
  distance: number
  similarity: number
}

/** Closest RELATED candidate to target (exact first; ties by id). null if none related. */
export function getNearestDomain(
  target: DomainId,
  candidates: readonly DomainId[],
  taxonomy: Domain[] = DEFAULT_TAXONOMY,
): NearestDomain | null {
  let best: NearestDomain | null = null
  for (const c of [...candidates].sort()) {
    const similarity = domainSimilarity(target, c, taxonomy)
    if (similarity <= 0) continue
    const distance = domainDistance(target, c, taxonomy)
    if (best === null || distance < best.distance) best = { domainId: c, distance, similarity }
  }
  return best
}

const UNRESOLVED: DomainResolution = { domainId: null, method: 'unresolved', confidence: 0 }

/** Resolve free text to a taxonomy domain: id -> tag -> fallback -> unresolved. Never throws or guesses. */
export function resolveDomain(
  text: string,
  taxonomy: Domain[] = DEFAULT_TAXONOMY,
  fallback: DomainFallbackResolver = NOOP_FALLBACK,
): DomainResolution {
  const norm = text.trim().toLowerCase()
  if (norm) {
    const byId = taxonomy.find((d) => d.id.toLowerCase() === norm)
    if (byId) return { domainId: byId.id, method: 'exact', confidence: 1 }
    const byTag = taxonomy.find((d) => d.tags.some((t) => t.toLowerCase() === norm))
    if (byTag) return { domainId: byTag.id, method: 'tag', confidence: 1 }
  }
  const m = fallback.resolve(text, taxonomy)
  if (m && indexOf(taxonomy).has(m.domainId) && Number.isFinite(m.confidence) && m.confidence >= 0 && m.confidence <= 1) {
    return { domainId: m.domainId, method: 'fallback', confidence: m.confidence }
  }
  return UNRESOLVED
}
