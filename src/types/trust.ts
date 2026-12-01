// Sprint 2 trust-graph types. Trust is ALWAYS per (person x domain) - there is no
// person-level competence/care/alignment/trust scalar anywhere in this model.

export type Axis = 'competence' | 'care' | 'alignment'
export type DomainId = string
export type PersonKind = 'person' | 'scientist' | 'publication' | 'institution'
export type Credential = 'rct' | 'meta-analysis' | 'expert-opinion' | 'anecdote' | 'social-post'

export interface Domain {
  id: DomainId
  name: string
  /** Parent domain id, or null for a top-level tree root. */
  parent: DomainId | null
  /** Lowercase aliases that resolve to this domain. */
  tags: string[]
}

export interface DomainMatch {
  domainId: DomainId
  confidence: number
}

export type DomainMethod = 'exact' | 'tag' | 'fallback' | 'unresolved'

export interface DomainResolution {
  domainId: DomainId | null
  method: DomainMethod
  confidence: number
}

export interface DomainFallbackResolver {
  resolve(text: string, taxonomy: Domain[]): DomainMatch | null
}

export interface Referral {
  via: string
  weight: number
  axis: Axis
}

/** Per (person x domain) record. null axis = unknown. Uncertainty is required, never null. */
export interface DomainRecord {
  competence: number | null
  care: number | null
  alignment: number | null
  uncertainty: number
  /** Direct interactions in THIS domain (PM decision #10). */
  directEvidenceCount: number
}

/** Input shape for validateAxes / setDomainRecord; everything optional. */
export type DomainRecordInput = Partial<DomainRecord>

export interface Person {
  id: string
  name: string
  kind: PersonKind
  referral: Referral | null
  domains: Record<DomainId, DomainRecord>
}

export interface Claim {
  id: string
  text: string
  domains: DomainId[]
  sourceId: string
  credential?: Credential
}

export type EdgeKind = 'referral' | 'vouch'

export interface Edge {
  id: string
  from: string
  to: string
  domain: DomainId
  weight: number
  uncertainty: number
  kind: EdgeKind
}

/** The slice of graph state the pure engine reads. */
export interface TrustGraphData {
  people: Readonly<Record<string, Person>>
  edges: Readonly<Record<string, Edge>>
}

export type RecordSource =
  | 'direct'
  | 'referral-prior'
  | 'care-prior'
  | 'transitive'
  | 'nearest-domain'
  | 'none'

export interface ResolvedRecord {
  competence: number
  care: number | null
  alignment: number | null
  uncertainty: number
  source: RecordSource
  directEvidenceCount: number
}

export interface TrustResult {
  score: number
  uncertainty: number
  consulted: boolean
  source: RecordSource
  reason?: 'care-gate'
  competence: number
  care: number | null
  alignment: number | null
  provenance: number
}

export interface ViaTrust {
  trust: number
  uncertainty: number
  path: string[]
}

export type Overlay =
  | 'high-credibility-off-team'
  | 'on-team-weak'
  | 'unknown-alignment'
  | 'none'

export interface RankResult {
  claimId: string
  /** null = care-gated (node not consulted). */
  rank: number | null
  consulted: boolean
  reason?: 'care-gate'
  evidence: number
  trust: number
  uncertainty: number
  confidence: number
  alignment: number | null
  overlay: Overlay
  domainId: DomainId | null
}

export interface TrustOptions {
  taxonomy?: Domain[]
  careExponent?: number
  careGateThreshold?: number
  referralLambda?: number
  maxTrustDepth?: number
  maxReferralDepth?: number
  derivedUncertaintyFloor?: number
}

export interface RankOptions extends TrustOptions {
  alpha?: number
  overlayHigh?: number
  overlayLow?: number
}

export type TrustGraphErrorCode =
  | 'claim-needs-domain'
  | 'axis-out-of-range'
  | 'invalid-axis'
  | 'uncertainty-required'
  | 'unknown-person'
  | 'invalid-domain'
  | 'self-edge'
  | 'duplicate-id'
  | 'cannot-remove-self'
  | 'invalid-count'
  | 'invalid-exponent'
  | 'invalid-option'
  | 'invalid-id'
  | 'invalid-kind'

export class TrustGraphError extends Error {
  readonly code: TrustGraphErrorCode
  constructor(code: TrustGraphErrorCode, message: string) {
    super(message)
    this.name = 'TrustGraphError'
    this.code = code
  }
}
