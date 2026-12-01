// Pure trust-graph engine. No store, DOM, clock, randomness or network; never mutates arguments.
import { DEFAULT_TAXONOMY } from '../constants/domains'
import {
  AXES,
  CARE_EXPONENT,
  CARE_GATE_THRESHOLD,
  DEFAULT_UNCERTAINTY,
  DERIVED_UNCERTAINTY_FLOOR,
  EVIDENCE_LADDER,
  EVIDENCE_UNCERTAINTY_DECAY,
  EVIDENCE_UNKNOWN,
  MAX_REFERRAL_DEPTH,
  MAX_TRUST_DEPTH,
  OVERLAY_HIGH,
  OVERLAY_LOW,
  PERSON_KINDS,
  RANK_ALPHA,
  REFERRAL_LAMBDA,
  SELF_ID,
  UNCERTAINTY_FLOOR,
  UNKNOWN_ALIGNMENT_NEUTRAL,
} from '../constants/trust'
import {
  TrustGraphError,
  type Axis,
  type Claim,
  type Credential,
  type Domain,
  type DomainId,
  type DomainRecord,
  type DomainRecordInput,
  type Edge,
  type EdgeKind,
  type Overlay,
  type Person,
  type PersonKind,
  type RankOptions,
  type RankResult,
  type Referral,
  type ResolvedRecord,
  type TrustGraphData,
  type TrustOptions,
  type TrustResult,
  type ViaTrust,
} from '../types/trust'
import { domainSimilarity, getNearestDomain } from './domains'

// ---------------------------------------------------------------- helpers

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0)
const isUnit = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1

interface Cfg {
  taxonomy: Domain[]
  careExponent: number
  careGateThreshold: number
  referralLambda: number
  maxTrustDepth: number
  maxReferralDepth: number
  derivedFloor: number
}

function cfg(o: TrustOptions = {}): Cfg {
  return {
    taxonomy: o.taxonomy ?? DEFAULT_TAXONOMY,
    careExponent: o.careExponent ?? CARE_EXPONENT,
    careGateThreshold: o.careGateThreshold ?? CARE_GATE_THRESHOLD,
    referralLambda: o.referralLambda ?? REFERRAL_LAMBDA,
    maxTrustDepth: o.maxTrustDepth ?? MAX_TRUST_DEPTH,
    maxReferralDepth: o.maxReferralDepth ?? MAX_REFERRAL_DEPTH,
    derivedFloor: o.derivedUncertaintyFloor ?? DERIVED_UNCERTAINTY_FLOOR,
  }
}

function requireId(id: unknown, what: string): string {
  if (typeof id !== 'string' || id.trim() === '') {
    throw new TrustGraphError('invalid-id', `${what} id must be a non-empty string`)
  }
  return id
}

function requireDomains(ids: readonly unknown[], taxonomy: Domain[] | null | undefined): void {
  if (taxonomy === null) return
  const known = new Set((taxonomy ?? DEFAULT_TAXONOMY).map((d) => d.id))
  for (const d of ids) {
    if (typeof d !== 'string' || !known.has(d)) throw new TrustGraphError('invalid-domain', `unknown domain: ${String(d)}`)
  }
}

function requireUnit(value: unknown, name: string): number {
  if (!isUnit(value)) {
    throw new TrustGraphError('axis-out-of-range', `${name} must be a finite number in [0,1], got ${String(value)}`)
  }
  return value
}

// ---------------------------------------------------------------- validation / constructors

/** Validate a (partial) per-domain record. Unknown axes stay null; uncertainty defaults to 1 and is never null. */
export function validateAxes(input: DomainRecordInput): DomainRecord {
  const out: DomainRecord = {
    competence: null,
    care: null,
    alignment: null,
    uncertainty: DEFAULT_UNCERTAINTY,
    directEvidenceCount: 0,
  }
  for (const axis of AXES) {
    const v = input[axis]
    out[axis] = v === undefined || v === null ? null : requireUnit(v, axis)
  }
  const u = input.uncertainty as number | null | undefined
  if (u === null) throw new TrustGraphError('uncertainty-required', 'uncertainty may not be null')
  if (u !== undefined) out.uncertainty = requireUnit(u, 'uncertainty')
  const n = input.directEvidenceCount
  if (n !== undefined) {
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) {
      throw new TrustGraphError('invalid-count', `directEvidenceCount must be a non-negative integer, got ${String(n)}`)
    }
    out.directEvidenceCount = n
  }
  return out
}

export function createPerson(input: { id: string; name: string; kind?: PersonKind }): Person {
  const id = requireId(input.id, 'person')
  const kind = input.kind ?? 'person'
  if (!(PERSON_KINDS as readonly string[]).includes(kind)) {
    throw new TrustGraphError('invalid-kind', `unknown person kind: ${String(kind)}`)
  }
  return { id, name: input.name, kind, referral: null, domains: {} }
}

/** `taxonomy` defaults to DEFAULT_TAXONOMY; pass `null` to skip the domain-id check (rehydrate). */
export function createClaim(
  input: {
    id: string
    text: string
    domains: DomainId[]
    sourceId: string
    credential?: Credential
  },
  taxonomy?: Domain[] | null,
): Claim {
  const id = requireId(input.id, 'claim')
  if (!Array.isArray(input.domains) || input.domains.length === 0) {
    throw new TrustGraphError('claim-needs-domain', 'a claim needs at least one domain')
  }
  requireDomains(input.domains, taxonomy)
  const claim: Claim = { id, text: input.text, domains: [...input.domains], sourceId: requireId(input.sourceId, 'source') }
  if (input.credential !== undefined) claim.credential = input.credential
  return claim
}

export function createEdge(
  input: {
    id: string
    from: string
    to: string
    domain: DomainId
    weight: number
    uncertainty?: number
    kind?: EdgeKind
  },
  taxonomy?: Domain[] | null,
): Edge {
  const id = requireId(input.id, 'edge')
  if (input.from === input.to) throw new TrustGraphError('self-edge', 'an edge may not connect a node to itself')
  requireDomains([input.domain], taxonomy)
  return {
    id,
    from: requireId(input.from, 'edge.from'),
    to: requireId(input.to, 'edge.to'),
    domain: requireId(input.domain, 'edge.domain'),
    weight: requireUnit(input.weight, 'weight'),
    uncertainty: input.uncertainty === undefined ? DEFAULT_UNCERTAINTY : requireUnit(input.uncertainty, 'uncertainty'),
    kind: input.kind ?? 'vouch',
  }
}

export function validateReferral(personId: string, ref: Referral): Referral {
  if (!(AXES as readonly string[]).includes(ref.axis as Axis)) {
    throw new TrustGraphError('invalid-axis', `unknown referral axis: ${String(ref.axis)}`)
  }
  const via = requireId(ref.via, 'referral.via')
  if (via === personId) throw new TrustGraphError('self-edge', 'a person cannot be referred by themselves')
  return { via, weight: requireUnit(ref.weight, 'weight'), axis: ref.axis }
}

/** One direct interaction: count+1 and uncertainty lowered (never below the floor, never raised). */
export function withDirectEvidence(record: DomainRecord): DomainRecord {
  const lowered = Math.max(UNCERTAINTY_FLOOR, record.uncertainty * EVIDENCE_UNCERTAINTY_DECAY)
  return {
    ...record,
    directEvidenceCount: record.directEvidenceCount + 1,
    uncertainty: Math.min(record.uncertainty, lowered),
  }
}

// ---------------------------------------------------------------- priors

/** care^exponent, exponent in (0,1) so low-ish care lifts to a modest competence prior. */
export function competencePrior(care: number, exponent: number = CARE_EXPONENT): number {
  if (!(exponent > 0 && exponent < 1)) {
    throw new TrustGraphError('invalid-exponent', `care exponent must be in (0,1), got ${String(exponent)}`)
  }
  return Math.pow(clamp01(care), exponent)
}

/** w * exp(-lambda * n). Negative / NaN counts are treated as 0. */
export function effectiveReferralWeight(
  weight: number,
  directEvidenceCount: number,
  lambda: number = REFERRAL_LAMBDA,
): number {
  const n = Number.isFinite(directEvidenceCount) && directEvidenceCount > 0 ? directEvidenceCount : 0
  return clamp01(weight * Math.exp(-lambda * n))
}

// ---------------------------------------------------------------- transitive trust

const adjacencyCache = new WeakMap<object, Map<string, Edge[]>>()

function adjacency(edges: Readonly<Record<string, Edge>>): Map<string, Edge[]> {
  let adj = adjacencyCache.get(edges)
  if (!adj) {
    adj = new Map()
    for (const e of Object.values(edges)) {
      const list = adj.get(e.from)
      if (list) list.push(e)
      else adj.set(e.from, [e])
    }
    for (const list of adj.values()) list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    adjacencyCache.set(edges, adj)
  }
  return adj
}

const NO_PATH: ViaTrust = { trust: 0, uncertainty: DEFAULT_UNCERTAINTY, path: [] }

/** Best path (<= maxTrustDepth hops) from -> to for a domain: max of prod(weight x similarity). */
export function viaTrust(
  graph: TrustGraphData,
  fromId: string,
  toId: string,
  domainId: DomainId,
  opts?: TrustOptions,
): ViaTrust {
  const c = cfg(opts)
  if (fromId === toId) return { trust: 1, uncertainty: 0, path: [fromId] }
  const adj = adjacency(graph.edges)
  let best: ViaTrust | null = null

  const better = (a: ViaTrust, b: ViaTrust): boolean => {
    if (a.trust !== b.trust) return a.trust > b.trust
    if (a.uncertainty !== b.uncertainty) return a.uncertainty < b.uncertainty
    if (a.path.length !== b.path.length) return a.path.length < b.path.length
    return a.path.join('\u0000') < b.path.join('\u0000')
  }

  const walk = (node: string, path: string[], trust: number, keep: number): void => {
    if (path.length - 1 >= c.maxTrustDepth) return
    for (const e of adj.get(node) ?? []) {
      if (path.includes(e.to)) continue
      const hop = e.weight * domainSimilarity(e.domain, domainId, c.taxonomy)
      if (!(hop > 0)) continue
      const nextTrust = trust * hop
      const nextKeep = keep * (1 - e.uncertainty)
      const nextPath = [...path, e.to]
      if (e.to === toId) {
        const cand: ViaTrust = { trust: nextTrust, uncertainty: 1 - nextKeep, path: nextPath }
        if (best === null || better(cand, best)) best = cand
      } else {
        walk(e.to, nextPath, nextTrust, nextKeep)
      }
    }
  }
  walk(fromId, [fromId], 1, 1)
  return best ?? NO_PATH
}

/** Single-hop domain-filtered trust from -> to. */
export function propagatedTrust(
  graph: TrustGraphData,
  fromId: string,
  toId: string,
  domainId: DomainId,
  opts?: TrustOptions,
): number {
  return viaTrust(graph, fromId, toId, domainId, { ...opts, maxTrustDepth: 1 }).trust
}

// ---------------------------------------------------------------- record resolution / trust

interface ReferralInfo {
  weightEff: number
  referrerTrust: number
  referrerAlignment: number | null
}

/** The user's own node is implicit (never stored); a referral via SELF_ID resolves to full trust, alignment 1. */
const SELF_REFERRER: Person = { id: SELF_ID, name: SELF_ID, kind: 'person', referral: null, domains: {} }

function referrerOf(g: TrustGraphData, person: Person | undefined, c: Cfg, depth: number): Person | null {
  const ref = person?.referral
  if (!person || !ref || ref.via === person.id || depth >= c.maxReferralDepth) return null
  if (ref.via === SELF_ID) return SELF_REFERRER
  return g.people[ref.via] ?? null
}

function recordOf(person: Person | undefined, d: DomainId): DomainRecord | null {
  return person?.domains[d] ?? null
}

function countOf(rec: DomainRecord | null): number {
  const n = rec?.directEvidenceCount ?? 0
  return Number.isFinite(n) && n > 0 ? n : 0
}

function weightEffFor(person: Person, rec: DomainRecord | null, c: Cfg): number {
  return effectiveReferralWeight(person.referral?.weight ?? 0, countOf(rec), c.referralLambda)
}

function referralInfo(g: TrustGraphData, person: Person, d: DomainId, c: Cfg, depth: number): ReferralInfo | null {
  const referrer = referrerOf(g, person, c, depth)
  if (!referrer) return null
  if (referrer === SELF_REFERRER) {
    return { weightEff: weightEffFor(person, recordOf(person, d), c), referrerTrust: 1, referrerAlignment: 1 }
  }
  const rt = trustInternal(g, referrer.id, d, c, depth + 1)
  return {
    weightEff: weightEffFor(person, recordOf(person, d), c),
    referrerTrust: rt.score,
    referrerAlignment: rt.alignment,
  }
}

function resolveInternal(g: TrustGraphData, id: string, d: DomainId, c: Cfg, depth: number): ResolvedRecord {
  const person = g.people[id]
  const rec = recordOf(person, d)
  const count = countOf(rec)
  const base = { directEvidenceCount: count }

  const needReferral =
    person !== undefined &&
    person.referral !== null &&
    (rec?.competence == null || (rec?.alignment == null && person.referral.axis === 'alignment'))
  const info = needReferral && person ? referralInfo(g, person, d, c, depth) : null
  const seededAlignment =
    info && person?.referral?.axis === 'alignment' ? info.referrerAlignment : null

  // 1. direct stated competence always wins
  if (rec && rec.competence !== null) {
    return {
      competence: rec.competence,
      care: rec.care,
      alignment: rec.alignment ?? seededAlignment,
      uncertainty: rec.uncertainty,
      source: 'direct',
      ...base,
    }
  }

  // 2. referral prior / care prior (mean if both)
  const priors: number[] = []
  if (info) {
    const initial = info.referrerTrust * (info.referrerAlignment ?? UNKNOWN_ALIGNMENT_NEUTRAL)
    priors.push(clamp01(initial * info.weightEff))
  }
  if (rec && rec.care !== null) priors.push(competencePrior(rec.care, c.careExponent))
  if (priors.length > 0) {
    const competence = priors.reduce((a, b) => a + b, 0) / priors.length
    return {
      competence,
      care: rec?.care ?? null,
      alignment: rec?.alignment ?? seededAlignment,
      uncertainty: info
        ? rec
          ? Math.max(rec.uncertainty, c.derivedFloor)
          : c.derivedFloor
        : rec?.uncertainty ?? DEFAULT_UNCERTAINTY,
      source: info ? 'referral-prior' : 'care-prior',
      ...base,
    }
  }

  // 3. transitive via me -> ... -> X
  if (id !== SELF_ID) {
    const via = viaTrust(g, SELF_ID, id, d, c)
    if (via.trust > 0) {
      return {
        competence: via.trust,
        care: rec?.care ?? null,
        alignment: rec?.alignment ?? null,
        uncertainty: Math.max(via.uncertainty, c.derivedFloor),
        source: 'transitive',
        ...base,
      }
    }
  }

  // 4. nearest related domain x similarity
  if (person) {
    // stub records (no competence and no care) must not shadow a real related record
    const usable = Object.keys(person.domains).filter((k) => {
      const r = person.domains[k]
      return r.competence !== null || r.care !== null
    })
    const near = getNearestDomain(d, usable, c.taxonomy)
    const nrec = near ? person.domains[near.domainId] : undefined
    if (near && nrec) {
      const raw = nrec.competence ?? (nrec.care !== null ? competencePrior(nrec.care, c.careExponent) : null)
      if (raw !== null) {
        return {
          competence: clamp01(raw * near.similarity),
          care: nrec.care,
          alignment: nrec.alignment,
          uncertainty: Math.max(nrec.uncertainty, c.derivedFloor),
          source: 'nearest-domain',
          ...base,
        }
      }
    }
  }

  // 5. nothing
  return {
    competence: 0,
    care: rec?.care ?? null,
    alignment: rec?.alignment ?? seededAlignment,
    uncertainty: DEFAULT_UNCERTAINTY,
    source: 'none',
    ...base,
  }
}

function provenanceInternal(g: TrustGraphData, id: string, d: DomainId, c: Cfg, depth: number): number {
  const person = g.people[id]
  const referrer = referrerOf(g, person, c, depth)
  if (!person || !referrer) return 1
  if (referrer === SELF_REFERRER) return 1
  const w = weightEffFor(person, recordOf(person, d), c)
  const a = resolveInternal(g, referrer.id, d, c, depth + 1).alignment ?? UNKNOWN_ALIGNMENT_NEUTRAL
  return clamp01(1 - w * (1 - a))
}

function trustInternal(g: TrustGraphData, id: string, d: DomainId, c: Cfg, depth: number): TrustResult {
  const r = resolveInternal(g, id, d, c, depth)
  const prov = provenanceInternal(g, id, d, c, depth)
  const gated = r.care !== null && r.care < c.careGateThreshold
  const score = gated ? 0 : clamp01(r.competence * (1 - r.uncertainty) * prov)
  const out: TrustResult = {
    score,
    uncertainty: r.uncertainty,
    consulted: !gated,
    source: r.source,
    competence: r.competence,
    care: r.care,
    alignment: r.alignment,
    provenance: prov,
  }
  if (gated) out.reason = 'care-gate'
  return out
}

export function resolveRecord(graph: TrustGraphData, personId: string, domainId: DomainId, opts?: TrustOptions): ResolvedRecord {
  return resolveInternal(graph, personId, domainId, cfg(opts), 0)
}

export function provenance(graph: TrustGraphData, personId: string, domainId: DomainId, opts?: TrustOptions): number {
  return provenanceInternal(graph, personId, domainId, cfg(opts), 0)
}

/** trust(R,d) x alignment(R) for X's referrer; 0 when X has no usable referral. */
export function initialTrust(graph: TrustGraphData, personId: string, domainId: DomainId, opts?: TrustOptions): number {
  const c = cfg(opts)
  const person = graph.people[personId]
  const info = person ? referralInfo(graph, person, domainId, c, 0) : null
  return info ? clamp01(info.referrerTrust * (info.referrerAlignment ?? UNKNOWN_ALIGNMENT_NEUTRAL)) : 0
}

export function trustScore(graph: TrustGraphData, personId: string, domainId: DomainId, opts?: TrustOptions): TrustResult {
  return trustInternal(graph, personId, domainId, cfg(opts), 0)
}

// ---------------------------------------------------------------- evidence / ranking

export function evidenceScore(credential?: Credential | string | null): number {
  if (typeof credential === 'string' && Object.prototype.hasOwnProperty.call(EVIDENCE_LADDER, credential)) {
    return EVIDENCE_LADDER[credential as Credential]
  }
  return EVIDENCE_UNKNOWN
}

/** Alignment is shown as an overlay, never a rank term. */
export function alignmentOverlay(
  evidence: number,
  alignment: number | null,
  opts: { overlayHigh?: number; overlayLow?: number } = {},
): Overlay {
  const high = opts.overlayHigh ?? OVERLAY_HIGH
  const low = opts.overlayLow ?? OVERLAY_LOW
  if (alignment === null) return 'unknown-alignment'
  if (evidence >= high && alignment <= low) return 'high-credibility-off-team'
  if (alignment >= high && evidence <= low) return 'on-team-weak'
  return 'none'
}

export function rankClaim(graph: TrustGraphData, claim: Claim, opts: RankOptions = {}): RankResult {
  const alpha = opts.alpha ?? RANK_ALPHA
  if (!isUnit(alpha)) throw new TrustGraphError('invalid-option', `alpha must be in [0,1], got ${String(alpha)}`)
  const c = cfg(opts)
  const evidence = evidenceScore(claim.credential)

  let best: { domainId: DomainId; rank: number; t: TrustResult } | null = null
  let firstGated: { domainId: DomainId; t: TrustResult } | null = null
  for (const d of claim.domains) {
    const t = trustInternal(graph, claim.sourceId, d, c, 0)
    if (!t.consulted) {
      firstGated ??= { domainId: d, t }
      continue
    }
    const rank = clamp01(alpha * evidence + (1 - alpha) * t.score)
    if (best === null || rank > best.rank) best = { domainId: d, rank, t }
  }

  if (best) {
    return {
      claimId: claim.id,
      rank: best.rank,
      consulted: true,
      evidence,
      trust: best.t.score,
      uncertainty: best.t.uncertainty,
      confidence: 1 - best.t.uncertainty,
      alignment: best.t.alignment,
      overlay: alignmentOverlay(evidence, best.t.alignment, opts),
      domainId: best.domainId,
    }
  }
  const g = firstGated
  const uncertainty = g ? g.t.uncertainty : DEFAULT_UNCERTAINTY
  const alignment = g ? g.t.alignment : null
  const res: RankResult = {
    claimId: claim.id,
    rank: null,
    consulted: false,
    evidence,
    trust: 0,
    uncertainty,
    confidence: 1 - uncertainty,
    alignment,
    overlay: alignmentOverlay(evidence, alignment, opts),
    domainId: g ? g.domainId : null,
  }
  if (g) res.reason = 'care-gate'
  return res
}

/** Descending by rank, null last, stable; does not mutate input. */
export function rankClaims(graph: TrustGraphData, claims: readonly Claim[], opts: RankOptions = {}): RankResult[] {
  return claims
    .map((cl) => rankClaim(graph, cl, opts))
    .sort((a, b) => {
      if (a.rank === null && b.rank === null) return 0
      if (a.rank === null) return 1
      if (b.rank === null) return -1
      return b.rank - a.rank
    })
}
