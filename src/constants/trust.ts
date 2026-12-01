import type { Credential } from '../types/trust'

/** The user's own node; root of every trust query. */
export const SELF_ID = 'me'

/** Care->competence prior exponent, must be in (0,1) (spec 4.1 "alpha<1"). */
export const CARE_EXPONENT = 0.5
/** Rank weight on evidence E (spec 5). */
export const RANK_ALPHA = 0.7
/** A KNOWN care below this fails the gate (node not consulted). */
export const CARE_GATE_THRESHOLD = 0.1
/** Referral weight decay rate per direct-evidence interaction. */
export const REFERRAL_LAMBDA = 0.3

export const EVIDENCE_LADDER: Readonly<Record<Credential, number>> = {
  rct: 1.0,
  'meta-analysis': 0.9,
  'expert-opinion': 0.6,
  anecdote: 0.3,
  'social-post': 0.1,
}
/** Score for an absent / unrecognised credential. */
export const EVIDENCE_UNKNOWN = 0

export const OVERLAY_HIGH = 0.7
export const OVERLAY_LOW = 0.3

export const MAX_TRUST_DEPTH = 3
export const MAX_REFERRAL_DEPTH = 3

/** Direct evidence never takes uncertainty below this. */
export const UNCERTAINTY_FLOOR = 0.02
/** Priors / transitive / nearest-domain values are never more certain than this. */
export const DERIVED_UNCERTAINTY_FLOOR = 0.5
/** Each direct-evidence interaction multiplies uncertainty by this (until the floor). */
export const EVIDENCE_UNCERTAINTY_DECAY = 0.8
/** Default uncertainty: maximum doubt. */
export const DEFAULT_UNCERTAINTY = 1
/** Alignment assumed for a referrer whose alignment is unknown. */
export const UNKNOWN_ALIGNMENT_NEUTRAL = 0.5

/** Domain similarity by tree distance (spec 4.3). */
export const DOMAIN_SIMILARITY = {
  same: 1,
  parentChild: 0.5,
  sibling: 0.25,
  unrelated: 0,
} as const

export const AXES = ['competence', 'care', 'alignment'] as const
export const PERSON_KINDS = ['person', 'scientist', 'publication', 'institution'] as const

export const TRUST_STORAGE_KEY = 'saw-trust-graph'
export const TRUST_STORAGE_VERSION = 1
