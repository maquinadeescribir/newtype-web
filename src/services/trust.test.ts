import { describe, it, expect } from 'vitest'
import {
  alignmentOverlay,
  competencePrior,
  createClaim,
  createEdge,
  createPerson,
  effectiveReferralWeight,
  evidenceScore,
  initialTrust,
  propagatedTrust,
  provenance,
  rankClaim,
  rankClaims,
  resolveRecord,
  trustScore,
  validateAxes,
  viaTrust,
  withDirectEvidence,
} from './trust'
import { DEFAULT_TAXONOMY } from '../constants/domains'
import { CARE_GATE_THRESHOLD, OVERLAY_HIGH, OVERLAY_LOW, RANK_ALPHA, SELF_ID } from '../constants/trust'
import { TrustGraphError } from '../types/trust'
import type { Claim, DomainRecordInput, Edge, Person, Referral, TrustGraphData } from '../types/trust'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v)
  }
  return o
}

interface PSpec {
  rec?: Record<string, DomainRecordInput>
  referral?: Referral
}
function graph(people: Record<string, PSpec>, edges: Array<[string, string, string, number, number?]> = []): TrustGraphData {
  const ps: Record<string, Person> = {}
  for (const [id, spec] of Object.entries(people)) {
    const p = createPerson({ id, name: id })
    for (const [d, r] of Object.entries(spec.rec ?? {})) p.domains[d] = validateAxes(r)
    p.referral = spec.referral ?? null
    ps[id] = p
  }
  const es: Record<string, Edge> = {}
  edges.forEach(([from, to, domain, weight, uncertainty], i) => {
    const id = `e${i}`
    es[id] = createEdge({ id, from, to, domain, weight, uncertainty })
  })
  return deepFreeze({ people: ps, edges: es })
}
const full = (c: number | null, care: number | null, al: number | null, u: number): DomainRecordInput => ({
  competence: c,
  care,
  alignment: al,
  uncertainty: u,
})
const code = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof TrustGraphError ? e.code : 'other'
  }
  return undefined
}

describe('constructors / validateAxes (AC-1, AC-2)', () => {
  it('T01 createPerson: empty domains, null referral, no person-level scalars', () => {
    const p = createPerson({ id: 'dad', name: 'Dad', kind: 'person' })
    expect(p).toEqual({ id: 'dad', name: 'Dad', kind: 'person', referral: null, domains: {} })
    expect('trust' in p).toBe(false)
    expect('competence' in p).toBe(false)
  })
  it('T02 directEvidenceCount lives on DomainRecord, not Person (PM #10)', () => {
    const p = createPerson({ id: 'dad', name: 'Dad' })
    expect('directEvidenceCount' in p).toBe(false)
    expect(validateAxes({}).directEvidenceCount).toBe(0)
  })
  it('T03 createClaim requires >=1 domain', () => {
    expect(code(() => createClaim({ id: 'c', text: 't', domains: [], sourceId: 's' }))).toBe('claim-needs-domain')
    const c = createClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 's', credential: 'rct' })
    expect(c.domains).toEqual(['math'])
  })
  it('T04 createEdge defaults: uncertainty 1, kind vouch', () => {
    const e = createEdge({ id: 'e', from: 'a', to: 'b', domain: 'math', weight: 0.5 })
    expect(e.uncertainty).toBe(1)
    expect(e.kind).toBe('vouch')
  })
  it('T05 edge weight / uncertainty range + self edge', () => {
    for (const w of [-0.1, 1.1, NaN]) {
      expect(code(() => createEdge({ id: 'e', from: 'a', to: 'b', domain: 'math', weight: w }))).toBe('axis-out-of-range')
    }
    expect(code(() => createEdge({ id: 'e', from: 'a', to: 'a', domain: 'math', weight: 0.5 }))).toBe('self-edge')
  })
  it('T07 validateAxes accepts valid record', () => {
    expect(validateAxes({ competence: 0.9, care: 0.8, alignment: 0.7, uncertainty: 0.15 })).toEqual({
      competence: 0.9,
      care: 0.8,
      alignment: 0.7,
      uncertainty: 0.15,
      directEvidenceCount: 0,
    })
  })
  it('T08 out-of-range axes throw naming the axis', () => {
    for (const axis of ['competence', 'care', 'alignment', 'uncertainty'] as const) {
      for (const bad of [-0.01, 1.01, NaN, Infinity]) {
        expect(code(() => validateAxes({ [axis]: bad }))).toBe('axis-out-of-range')
      }
      try {
        validateAxes({ [axis]: 2 })
      } catch (e) {
        expect((e as Error).message).toContain(axis)
      }
    }
  })
  it('T09 uncertainty null throws uncertainty-required', () => {
    expect(code(() => validateAxes({ uncertainty: null as unknown as number }))).toBe('uncertainty-required')
  })
  it('T10 omitted axes -> null, uncertainty defaults to 1', () => {
    expect(validateAxes({ competence: 0.9 })).toMatchObject({ competence: 0.9, care: null, alignment: null, uncertainty: 1 })
  })
  it('T11 validateAxes does not mutate / returns new object', () => {
    const input = deepFreeze({ competence: 0.5 })
    const out = validateAxes(input)
    expect(out).not.toBe(input)
  })
  it('invalid directEvidenceCount rejected', () => {
    for (const n of [-1, NaN, 1.5]) expect(code(() => validateAxes({ directEvidenceCount: n }))).toBe('invalid-count')
  })
  it('withDirectEvidence: count+1, uncertainty strictly lower then floored, never raised', () => {
    const r0 = validateAxes({ competence: 0.5 })
    const r1 = withDirectEvidence(r0)
    expect(r1.directEvidenceCount).toBe(1)
    expect(r1.uncertainty).toBeLessThan(1)
    expect(r1.uncertainty).toBeGreaterThan(0)
    let r = r0
    for (let i = 0; i < 100; i++) r = withDirectEvidence(r)
    const floor = r.uncertainty
    expect(withDirectEvidence(r).uncertainty).toBeLessThanOrEqual(floor)
    expect(floor).toBeGreaterThan(0)
    expect(withDirectEvidence(validateAxes({ uncertainty: 0.001 })).uncertainty).toBeLessThanOrEqual(0.001)
  })
})

describe('priors (AC-5)', () => {
  it('T31 competencePrior = care^0.5 by default', () => {
    expect(competencePrior(0.25)).toBeCloseTo(0.5, 4)
    expect(competencePrior(0)).toBe(0)
    expect(competencePrior(1)).toBe(1)
  })
  it('T32 exponent must be in (0,1)', () => {
    for (const e of [0, 1, 1.5, -1, NaN]) expect(code(() => competencePrior(0.5, e))).toBe('invalid-exponent')
    expect(competencePrior(0.25, 0.25)).toBeCloseTo(Math.pow(0.25, 0.25), 4)
  })
  it('T33 care-only record: competence = prior, uncertainty unchanged (1)', () => {
    const g = graph({ x: { rec: { math: full(null, 0.25, null, 1) } } })
    const r = resolveRecord(g, 'x', 'math')
    expect(r.competence).toBeCloseTo(0.5, 4)
    expect(r.uncertainty).toBe(1)
    expect(r.source).toBe('care-prior')
  })
  it('T34 direct competence wins over care prior', () => {
    const g = graph({ x: { rec: { math: full(0.9, 0.25, null, 0.2) } } })
    const r = resolveRecord(g, 'x', 'math')
    expect(r.competence).toBe(0.9)
    expect(r.source).toBe('direct')
  })
  it('T35 nothing known -> competence 0, uncertainty 1, source none', () => {
    const g = graph({ x: { rec: { math: full(null, null, null, 0.3) } }, y: {} })
    for (const id of ['x', 'y', 'ghost']) {
      const r = resolveRecord(g, id, 'math')
      expect(r).toMatchObject({ competence: 0, uncertainty: 1, source: 'none' })
    }
  })
  it('T36 effectiveReferralWeight w*exp(-l*n)', () => {
    expect(effectiveReferralWeight(0.9, 0)).toBeCloseTo(0.9, 4)
    expect(effectiveReferralWeight(0.9, 1)).toBeCloseTo(0.9 * Math.exp(-0.3), 4)
    expect(effectiveReferralWeight(0.9, 10)).toBeCloseTo(0.9 * Math.exp(-3), 4)
    expect(effectiveReferralWeight(0.9, 2, 0.5)).toBeCloseTo(0.9 * Math.exp(-1), 4)
  })
  it('T37 negative / NaN counts treated as 0', () => {
    expect(effectiveReferralWeight(0.9, -5)).toBeCloseTo(0.9, 4)
    expect(effectiveReferralWeight(0.9, NaN)).toBeCloseTo(0.9, 4)
  })
  it('T38 weight decreases monotonically with count', () => {
    let prev = Infinity
    for (let n = 0; n < 20; n++) {
      const w = effectiveReferralWeight(0.9, n)
      expect(w).toBeLessThanOrEqual(prev)
      prev = w
    }
  })
})

describe('referral priors & provenance (AC-6)', () => {
  const R: PSpec = { rec: { math: full(0.9, 0.9, 0.7, 0) } }
  const base = (xrec: Record<string, DomainRecordInput> = {}): TrustGraphData =>
    graph({
      r: { rec: { math: full(0.9, 0.9, 0.7, 0) } },
      x: { rec: xrec, referral: { via: 'r', weight: 0.9, axis: 'alignment' } },
    })
  void R
  it('T39 trust(R) = c * (1-u) * gate * prov', () => {
    const g = graph({ r: { rec: { math: full(0.9, 0.9, 1, 0.1) } } })
    expect(trustScore(g, 'r', 'math').score).toBeCloseTo(0.81, 4)
  })
  it('T40 initialTrust and referral-seeded competence (n=0)', () => {
    const g = graph({
      r: { rec: { math: full(0.9, 0.9, 0.7, 0.1) } },
      x: { referral: { via: 'r', weight: 0.9, axis: 'alignment' } },
    })
    expect(initialTrust(g, 'x', 'math')).toBeCloseTo(0.81 * 0.7, 4)
    const rec = resolveRecord(g, 'x', 'math')
    expect(rec.competence).toBeCloseTo(0.81 * 0.7 * 0.9, 4)
    expect(rec.source).toBe('referral-prior')
  })
  it('T41 per-domain evidence decays the referral prior', () => {
    const g = graph({
      r: { rec: { math: full(0.9, 0.9, 0.7, 0.1) } },
      x: { rec: { math: { directEvidenceCount: 1 } }, referral: { via: 'r', weight: 0.9, axis: 'alignment' } },
    })
    expect(resolveRecord(g, 'x', 'math').competence).toBeCloseTo(0.567 * 0.9 * Math.exp(-0.3), 4)
  })
  it('T42 referrer alignment changes initialTrust and provenance', () => {
    const mk = (a: number) =>
      graph({
        r: { rec: { math: full(0.9, 0.9, a, 0.1) } },
        x: { referral: { via: 'r', weight: 0.9, axis: 'competence' } },
      })
    expect(initialTrust(mk(0.9), 'x', 'math')).toBeGreaterThan(initialTrust(mk(0.1), 'x', 'math'))
    expect(provenance(mk(0.9), 'x', 'math')).toBeGreaterThan(provenance(mk(0.1), 'x', 'math'))
  })
  it('T43 no referral -> provenance 1, initialTrust 0', () => {
    const g = graph({ x: {} })
    expect(provenance(g, 'x', 'math')).toBe(1)
    expect(initialTrust(g, 'x', 'math')).toBe(0)
  })
  it('T44 provenance = 1 - w_eff(1 - alignment(R))', () => {
    expect(provenance(base(), 'x', 'math')).toBeCloseTo(1 - 0.9 * 0.3, 4)
    const g10 = base({ math: { directEvidenceCount: 10 } })
    expect(provenance(g10, 'x', 'math')).toBeCloseTo(1 - 0.9 * Math.exp(-3) * 0.3, 4)
  })
  it('T45 unknown referrer alignment -> neutral 0.5', () => {
    const g = graph({
      r: { rec: { math: full(0.9, 0.9, null, 0.1) } },
      x: { referral: { via: 'r', weight: 1, axis: 'competence' } },
    })
    expect(provenance(g, 'x', 'math')).toBeCloseTo(0.5, 4)
  })
  it('T46 decay reads the per-domain DomainRecord count, not other domains', () => {
    const g = graph({
      r: { rec: { math: full(0.9, 0.9, 0.7, 0.1), history: full(0.9, 0.9, 0.7, 0.1) } },
      x: { rec: { history: { directEvidenceCount: 50 } }, referral: { via: 'r', weight: 0.9, axis: 'alignment' } },
    })
    expect(provenance(g, 'x', 'math')).toBeCloseTo(1 - 0.9 * 0.3, 4)
    expect(provenance(g, 'x', 'history')).toBeLessThan(1)
    expect(provenance(g, 'x', 'history')).toBeGreaterThan(provenance(g, 'x', 'math'))
  })
  it('referral axis alignment seeds alignment; other axes do not', () => {
    const mk = (axis: 'alignment' | 'care') =>
      graph({
        r: { rec: { math: full(0.9, 0.9, 0.7, 0.1) } },
        x: { referral: { via: 'r', weight: 0.9, axis } },
      })
    expect(resolveRecord(mk('alignment'), 'x', 'math').alignment).toBeCloseTo(0.7, 4)
    expect(resolveRecord(mk('care'), 'x', 'math').alignment).toBeNull()
  })
  it('referral cycles and self-referral terminate', () => {
    const g = graph({
      a: { referral: { via: 'b', weight: 0.9, axis: 'competence' } },
      b: { referral: { via: 'a', weight: 0.9, axis: 'competence' } },
      s: { referral: { via: 's', weight: 0.9, axis: 'competence' } },
    })
    expect(Number.isFinite(trustScore(g, 'a', 'math').score)).toBe(true)
    expect(trustScore(g, 's', 'math').score).toBe(0)
    expect(provenance(g, 's', 'math')).toBe(1)
  })
  it('dangling referral ignored', () => {
    const g = graph({ x: { rec: { math: full(0.8, 0.8, null, 0.1) }, referral: { via: 'ghost', weight: 0.9, axis: 'competence' } } })
    expect(provenance(g, 'x', 'math')).toBe(1)
    expect(trustScore(g, 'x', 'math').score).toBeCloseTo(0.72, 4)
  })
})

describe('propagation (AC-7)', () => {
  it('T47 single hop', () => {
    const g = graph({ dad: {} }, [[SELF_ID, 'dad', 'math', 0.9]])
    expect(propagatedTrust(g, SELF_ID, 'dad', 'math')).toBeCloseTo(0.9, 4)
  })
  it('T48 no edge -> 0', () => {
    expect(propagatedTrust(graph({ dad: {} }), SELF_ID, 'dad', 'math')).toBe(0)
  })
  it('T49 related domain scaled by similarity', () => {
    const g = graph({ dad: {} }, [[SELF_ID, 'dad', 'music', 0.8]])
    expect(propagatedTrust(g, SELF_ID, 'dad', 'music/hip-hop')).toBeCloseTo(0.4, 4)
  })
  it('T50 unrelated domain -> 0', () => {
    const g = graph({ dad: {} }, [[SELF_ID, 'dad', 'math', 0.9]])
    expect(propagatedTrust(g, SELF_ID, 'dad', 'music/hip-hop')).toBe(0)
  })
  it('T51 best of multiple edges', () => {
    const g = graph({ dad: {} }, [
      [SELF_ID, 'dad', 'math', 0.9],
      [SELF_ID, 'dad', 'music/hip-hop', 0.1],
    ])
    expect(propagatedTrust(g, SELF_ID, 'dad', 'music/hip-hop')).toBeCloseTo(0.1, 4)
  })
  it('T53 multi-hop product', () => {
    const g = graph({ a: {}, b: {} }, [
      [SELF_ID, 'a', 'math', 0.8],
      ['a', 'b', 'math', 0.5],
    ])
    const v = viaTrust(g, SELF_ID, 'b', 'math')
    expect(v.trust).toBeCloseTo(0.4, 4)
    expect(v.path).toEqual([SELF_ID, 'a', 'b'])
  })
  it('T54 unreachable -> 0, empty path, uncertainty 1', () => {
    expect(viaTrust(graph({ a: {} }), SELF_ID, 'a', 'math')).toEqual({ trust: 0, uncertainty: 1, path: [] })
  })
  it('T55 cycles terminate', () => {
    const g = graph({ a: {}, b: {} }, [
      [SELF_ID, 'a', 'math', 0.9],
      ['a', 'b', 'math', 0.9],
      ['b', 'a', 'math', 0.9],
      ['b', SELF_ID, 'math', 0.9],
    ])
    expect(viaTrust(g, SELF_ID, 'b', 'math').trust).toBeCloseTo(0.81, 4)
  })
  it('T56 picks the strongest of competing paths', () => {
    const g = graph({ a: {}, b: {}, t: {} }, [
      [SELF_ID, 'a', 'math', 0.9],
      ['a', 't', 'math', 0.5],
      [SELF_ID, 'b', 'math', 0.6],
      ['b', 't', 'math', 0.9],
    ])
    const v = viaTrust(g, SELF_ID, 't', 'math')
    expect(v.trust).toBeCloseTo(0.54, 4)
    expect(v.path).toEqual([SELF_ID, 'b', 't'])
  })
  it('T57 depth cap: 3 hops ok, 4 hops not', () => {
    const chain = (n: number) => {
      const ids = ['n1', 'n2', 'n3', 'n4']
      const people: Record<string, PSpec> = {}
      ids.forEach((i) => (people[i] = {}))
      const edges: Array<[string, string, string, number]> = []
      const seq = [SELF_ID, ...ids.slice(0, n)]
      for (let i = 0; i < n; i++) edges.push([seq[i], seq[i + 1], 'math', 0.9])
      return { g: graph(people, edges), target: seq[n] }
    }
    const c3 = chain(3)
    expect(viaTrust(c3.g, SELF_ID, c3.target, 'math').trust).toBeCloseTo(0.729, 4)
    const c4 = chain(4)
    expect(viaTrust(c4.g, SELF_ID, c4.target, 'math').trust).toBe(0)
    expect(viaTrust(c4.g, SELF_ID, c4.target, 'math', { maxTrustDepth: 4 }).trust).toBeCloseTo(0.6561, 4)
  })
  it('T58 path uncertainty compounds', () => {
    const g = graph({ a: {}, b: {} }, [
      [SELF_ID, 'a', 'math', 0.8, 0.2],
      ['a', 'b', 'math', 0.5, 0.5],
    ])
    expect(viaTrust(g, SELF_ID, 'b', 'math').uncertainty).toBeCloseTo(0.6, 4)
  })
  it('T59 transitive source in resolveRecord, uncertainty >= derived floor', () => {
    const g = graph({ a: {}, x: {} }, [
      [SELF_ID, 'a', 'math', 0.8, 0.1],
      ['a', 'x', 'math', 0.5, 0.1],
    ])
    const r = resolveRecord(g, 'x', 'math')
    expect(r.source).toBe('transitive')
    expect(r.competence).toBeCloseTo(0.4, 4)
    expect(r.uncertainty).toBeGreaterThanOrEqual(0.5)
  })
  it('T60 deterministic tie-break', () => {
    const g = graph({ a: {}, b: {}, t: {} }, [
      [SELF_ID, 'b', 'math', 0.5],
      ['b', 't', 'math', 0.5],
      [SELF_ID, 'a', 'math', 0.5],
      ['a', 't', 'math', 0.5],
    ])
    expect(viaTrust(g, SELF_ID, 't', 'math').path).toEqual([SELF_ID, 'a', 't'])
  })
})

describe('trustScore (AC-8)', () => {
  it('T61 dad/math', () => {
    const g = graph({ dad: { rec: { math: full(0.9, 0.9, 0.8, 0.15) } } })
    expect(trustScore(g, 'dad', 'math').score).toBeCloseTo(0.765, 4)
  })
  it('T62 low competence + uncertainty', () => {
    const g = graph({ dad: { rec: { history: full(0.3, 0.2, 0.5, 0.4) } } })
    expect(trustScore(g, 'dad', 'history').score).toBeCloseTo(0.18, 4)
  })
  it('T63 care gate: low care -> 0, not consulted', () => {
    const g = graph({ dad: { rec: { 'music/hip-hop': full(0.02, 0.02, null, 0.9) } } })
    const t = trustScore(g, 'dad', 'music/hip-hop')
    expect(t.score).toBe(0)
    expect(t.consulted).toBe(false)
    expect(t.reason).toBe('care-gate')
  })
  it('T64 uncertainty 1 -> trust exactly 0, still consulted', () => {
    const g = graph({ dad: { rec: { math: full(0.9, 0.9, null, 1) } } })
    const t = trustScore(g, 'dad', 'math')
    expect(t.score).toBe(0)
    expect(t.consulted).toBe(true)
  })
  it('T65 provenance multiplies in', () => {
    const g = graph({
      r: { rec: { math: full(0.9, 0.9, 0.7, 0.1) } },
      x: { rec: { math: full(0.9, 0.8, null, 0.1) }, referral: { via: 'r', weight: 0.9, axis: 'competence' } },
    })
    expect(trustScore(g, 'x', 'math').score).toBeCloseTo(0.9 * 0.9 * 0.73, 4)
  })
  it('T66 nearest-domain fallback: scaled, uncertainty >= record', () => {
    const g = graph({ dj: { rec: { music: full(0.8, 0.9, 0.5, 0.1) } } })
    const r = resolveRecord(g, 'dj', 'music/hip-hop')
    expect(r.source).toBe('nearest-domain')
    expect(r.competence).toBeCloseTo(0.4, 4)
    expect(r.uncertainty).toBeGreaterThanOrEqual(0.1)
    expect(trustScore(g, 'dj', 'music/hip-hop').score).toBeLessThan(trustScore(g, 'dj', 'music').score)
  })
  it('T67 trust is per-domain', () => {
    const g = graph({ m: { rec: { math: full(1, 1, null, 0) } } })
    expect(trustScore(g, 'm', 'math').score).toBe(1)
    expect(trustScore(g, 'm', 'music/hip-hop').score).toBe(0)
  })
  it('T68 does not mutate (frozen inputs) and is deterministic', () => {
    const g = graph({ dad: { rec: { math: full(0.9, 0.9, 0.8, 0.15) } } })
    expect(trustScore(g, 'dad', 'math')).toEqual(trustScore(g, 'dad', 'math'))
  })
})

describe('ranking (AC-9..AC-11)', () => {
  const claim = (id: string, sourceId: string, domains: string[], credential?: Claim['credential']): Claim =>
    createClaim({ id, text: id, domains, sourceId, credential })
  const dadGraph = graph({ dad: { rec: { math: full(0.9, 0.9, 0.8, 0.15) } } })

  it('T69 rank = a*E + (1-a)*T', () => {
    const r = rankClaim(dadGraph, claim('c', 'dad', ['math'], 'rct'))
    expect(r.rank).toBeCloseTo(0.7 + 0.3 * 0.765, 4)
    expect(r.consulted).toBe(true)
    expect(r.domainId).toBe('math')
  })
  it('T70 evidenceScore ladder', () => {
    expect(evidenceScore('rct')).toBe(1)
    expect(evidenceScore('meta-analysis')).toBe(0.9)
    expect(evidenceScore('expert-opinion')).toBe(0.6)
    expect(evidenceScore('anecdote')).toBe(0.3)
    expect(evidenceScore('social-post')).toBe(0.1)
    expect(evidenceScore(undefined)).toBe(0)
    expect(evidenceScore('constructor')).toBe(0)
    expect(evidenceScore('nonsense')).toBe(0)
  })
  it('T71 multi-domain claim takes best consulted domain', () => {
    const g = graph({ p: { rec: { math: full(0.2, 0.9, null, 0.5), history: full(0.9, 0.9, null, 0.1) } } })
    const r = rankClaim(g, claim('c', 'p', ['math', 'history'], 'anecdote'))
    expect(r.domainId).toBe('history')
  })
  it('T72 multi-domain: gated domain skipped, other consulted', () => {
    const g = graph({ p: { rec: { math: full(0.9, 0.01, null, 0.1), history: full(0.5, 0.9, null, 0.1) } } })
    const r = rankClaim(g, claim('c', 'p', ['math', 'history'], 'anecdote'))
    expect(r.consulted).toBe(true)
    expect(r.domainId).toBe('history')
  })
  it('T73 stranger with rct outranks trusted social-post; flips with alpha', () => {
    const g = graph({ friend: { rec: { math: full(1, 1, null, 0) } } })
    const a = claim('A', 'stranger', ['math'], 'rct')
    const b = claim('B', 'friend', ['math'], 'social-post')
    expect(rankClaims(g, [b, a]).map((r) => r.claimId)).toEqual(['A', 'B'])
    expect(rankClaims(g, [a, b], { alpha: 0.2 }).map((r) => r.claimId)).toEqual(['B', 'A'])
  })
  it('T74 alpha extremes: exactly E / exactly T; invalid alpha throws', () => {
    const c = claim('c', 'dad', ['math'], 'expert-opinion')
    expect(rankClaim(dadGraph, c, { alpha: 1 }).rank).toBe(0.6)
    expect(rankClaim(dadGraph, c, { alpha: 0 }).rank).toBe(trustScore(dadGraph, 'dad', 'math').score)
    for (const a of [-0.1, 1.1, NaN]) expect(code(() => rankClaim(dadGraph, c, { alpha: a }))).toBe('invalid-option')
  })
  it('T75 care gate threshold boundary', () => {
    const at = (care: number) => rankClaim(graph({ p: { rec: { math: full(0.9, care, null, 0.1) } } }), claim('c', 'p', ['math'], 'rct'))
    expect(at(0.099).rank).toBeNull()
    expect(at(0.099).consulted).toBe(false)
    expect(at(0.099).reason).toBe('care-gate')
    expect(at(0.1).rank).not.toBeNull()
  })
  it('T76 rankClaims sorts desc, nulls last, stable, no mutation', () => {
    const g = graph({
      gated: { rec: { math: full(0.9, 0.01, null, 0.1) } },
      ok: { rec: { math: full(0.9, 0.9, null, 0.1) } },
    })
    const claims = deepFreeze([
      claim('g1', 'gated', ['math'], 'rct'),
      claim('t1', 'ok', ['math'], 'anecdote'),
      claim('t2', 'ok', ['math'], 'anecdote'),
      claim('t3', 'ok', ['math'], 'rct'),
    ])
    expect(rankClaims(g, claims).map((r) => r.claimId)).toEqual(['t3', 't1', 't2', 'g1'])
    expect(rankClaims(g, [])).toEqual([])
  })
  it('T77 orphan sourceId is safe', () => {
    const r = rankClaim(graph({}), claim('c', 'ghost', ['math'], 'rct'))
    expect(r.rank).toBeCloseTo(0.7, 4)
    expect(r.trust).toBe(0)
  })
  it('T78 uncertainty and confidence reported', () => {
    const r = rankClaim(dadGraph, claim('c', 'dad', ['math'], 'rct'))
    expect(r.uncertainty).toBeCloseTo(0.15, 4)
    expect(r.confidence).toBeCloseTo(0.85, 4)
  })
  it('T79 property: rank in [0,1] or null for random graphs', () => {
    let seed = 12345
    const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
    const maybe = () => (rnd() < 0.3 ? null : rnd())
    for (let i = 0; i < 200; i++) {
      const g = graph({ p: { rec: { math: { competence: maybe(), care: maybe(), alignment: maybe(), uncertainty: rnd() } } } }, [
        [SELF_ID, 'p', 'math', rnd(), rnd()],
      ])
      const r = rankClaim(g, claim('c', 'p', ['math'], (['rct', 'anecdote', undefined] as const)[i % 3]), { alpha: rnd() })
      if (r.rank !== null) {
        expect(r.rank).toBeGreaterThanOrEqual(0)
        expect(r.rank).toBeLessThanOrEqual(1)
      }
      expect(r.uncertainty).toBeGreaterThanOrEqual(0)
      expect(r.uncertainty).toBeLessThanOrEqual(1)
    }
  })
  it('T80 performance: 200 people / 1000 edges / 100 claims < 100ms budget (generous)', () => {
    const people: Record<string, PSpec> = {}
    for (let i = 0; i < 200; i++) people[`p${i}`] = { rec: { math: full(0.7, 0.7, 0.5, 0.3) }, referral: i > 0 ? { via: `p${i - 1}`, weight: 0.5, axis: 'competence' } : undefined }
    const edges: Array<[string, string, string, number]> = []
    for (let i = 0; i < 1000; i++) edges.push([i % 7 === 0 ? SELF_ID : `p${i % 200}`, `p${(i * 7 + 1) % 200}`, 'math', 0.5])
    const g = graph(people, edges)
    const claims = Array.from({ length: 100 }, (_, i) => claim(`c${i}`, `p${(i * 2) % 200}`, ['math'], 'anecdote'))
    const t0 = performance.now()
    const out = rankClaims(g, claims)
    const dt = performance.now() - t0
    expect(out).toHaveLength(100)
    expect(dt).toBeLessThan(100)
  })
})

describe('alignment overlay (AC-12)', () => {
  it('T81 high credibility off-team', () => expect(alignmentOverlay(0.9, 0.2)).toBe('high-credibility-off-team'))
  it('T82 unknown alignment', () => expect(alignmentOverlay(0.9, null)).toBe('unknown-alignment'))
  it('T83 on-team-weak', () => expect(alignmentOverlay(0.1, 0.95)).toBe('on-team-weak'))
  it('T84 alignment never changes rank', () => {
    const ranks = [0, 0.5, 1, null].map((a) => {
      const g = graph({ p: { rec: { math: { competence: 0.8, care: 0.8, alignment: a, uncertainty: 0.2 } } } })
      return rankClaim(g, createClaim({ id: 'c', text: 'c', domains: ['math'], sourceId: 'p', credential: 'rct' })).rank as number
    })
    for (const r of ranks) expect(r).toBeCloseTo(ranks[0], 6)
  })
  it('T85 off-team credible claim is not demoted and is flagged', () => {
    const g = graph({ p: { rec: { math: full(0.95, 0.9, 0.05, 0.1) } } })
    const r = rankClaim(g, createClaim({ id: 'c', text: 'c', domains: ['math'], sourceId: 'p', credential: 'rct' }))
    expect(r.rank as number).toBeGreaterThanOrEqual(0.8)
    expect(r.overlay).toBe('high-credibility-off-team')
  })
  it('T86 on-team weak claim ranks low and is flagged', () => {
    const g = graph({ p: { rec: { math: full(0.9, 0.9, 0.95, 0.1) } } })
    const r = rankClaim(g, createClaim({ id: 'c', text: 'c', domains: ['math'], sourceId: 'p', credential: 'social-post' }))
    expect(r.rank as number).toBeLessThan(0.5)
    expect(r.overlay).toBe('on-team-weak')
  })
  it('uses custom taxonomy option without error', () => {
    const g = graph({ dad: { rec: { math: full(0.9, 0.9, 0.8, 0.15) } } })
    expect(trustScore(g, 'dad', 'math', { taxonomy: DEFAULT_TAXONOMY }).score).toBeCloseTo(0.765, 4)
  })
})

// ------------------------------------------------------------------ hardening / BSA coverage gaps
describe('hardening: engine fixes', () => {
  it('AC-10 stub record does not shadow a real related record (music c=.8 + empty hip-hop stub)', () => {
    const g = graph({ p: { rec: { music: full(0.8, null, null, 0.2), 'music/hip-hop': {} } } })
    const r = resolveRecord(g, 'p', 'music/hip-hop')
    expect(r.source).toBe('nearest-domain')
    expect(r.competence).toBeCloseTo(0.4, 4)
  })
  it('AC-9 self-referral via me is computed (trust 1, alignment 1), not silently ignored', () => {
    const g = graph({ x: { referral: { via: SELF_ID, weight: 0.8, axis: 'alignment' } } })
    const r = resolveRecord(g, 'x', 'math')
    expect(r.source).toBe('referral-prior')
    expect(r.competence).toBeCloseTo(0.8, 4)
    expect(provenance(g, 'x', 'math')).toBeCloseTo(1, 4)
    expect(trustScore(g, 'x', 'math').score).toBeCloseTo(0.4, 4)
  })
  it('AC-5 createEdge / createClaim reject unknown domain ids', () => {
    expect(code(() => createEdge({ id: 'e', from: 'a', to: 'b', domain: 'nope', weight: 0.5 }))).toBe('invalid-domain')
    expect(code(() => createClaim({ id: 'c', text: 't', domains: ['math', 'nope'], sourceId: 'p' }))).toBe('invalid-domain')
    expect(code(() => createClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 'p' }))).toBeUndefined()
  })
})

describe('hardening: BSA coverage gaps (engine)', () => {
  const dad = () => graph({ dad: { rec: { math: full(0.9, 0.8, 0.7, 0.15), history: full(0.3, 0.2, 0.5, 0.4) } } })
  const claim = (credential: Claim['credential'], domains = ['math'], sourceId = 'dad'): Claim =>
    createClaim({ id: `c-${String(credential)}`, text: 't', domains, sourceId, credential })

  it('T51 no global trust accessor; math 0.9 and hip-hop 0.1 are independent', async () => {
    const mod = await import('./trust')
    expect('globalTrust' in mod).toBe(false)
    const g = graph({ p: { rec: { math: full(0.9, null, null, 0), 'music/hip-hop': full(0.1, null, null, 0) } } })
    expect(trustScore(g, 'p', 'math').score).toBeCloseTo(0.9, 4)
    expect(trustScore(g, 'p', 'music/hip-hop').score).toBeCloseTo(0.1, 4)
  })
  it('T52 mathematician rap take -> T=0 (rank is evidence only)', () => {
    const g = graph({ m: { rec: { math: full(1.0, null, null, 0) } } })
    expect(trustScore(g, 'm', 'music/hip-hop').score).toBe(0)
    const r = rankClaim(g, claim('anecdote', ['music/hip-hop'], 'm'))
    expect(r.trust).toBe(0)
    expect(r.rank as number).toBeCloseTo(0.7 * 0.3, 4)
  })
  it('T55 per-hop similarity: 0.8 x 0.5 x 0.5 x 1 = 0.2', () => {
    const g = graph({ a: {}, b: {} }, [
      [SELF_ID, 'a', 'music', 0.8],
      ['a', 'b', 'music/hip-hop', 0.5],
    ])
    const v = viaTrust(g, SELF_ID, 'b', 'music/hip-hop')
    expect(v.trust).toBeCloseTo(0.2, 4)
  })
  it('T70 expert-opinion claim at T=0.765 ranks 0.6495', () => {
    expect(rankClaim(dad(), claim('expert-opinion')).rank as number).toBeCloseTo(0.6495, 4)
  })
  it('T71 social-post claim at T=0.765 ranks 0.2995; credential ordering at fixed T', () => {
    const g = dad()
    const rank = (c: Claim['credential']) => rankClaim(g, claim(c)).rank as number
    expect(rank('social-post')).toBeCloseTo(0.2995, 4)
    expect(rank('rct')).toBeGreaterThan(rank('expert-opinion'))
    expect(rank('expert-opinion')).toBeGreaterThan(rank('social-post'))
  })
  it('T77 custom careGateThreshold 0.5: dad/history gated, dad/math consulted', () => {
    const g = dad()
    expect(trustScore(g, 'dad', 'history', { careGateThreshold: 0.5 }).consulted).toBe(false)
    expect(trustScore(g, 'dad', 'math', { careGateThreshold: 0.5 }).consulted).toBe(true)
  })
  it('T83 overlay boundaries are inclusive; exported thresholds', () => {
    expect(OVERLAY_HIGH).toBe(0.7)
    expect(OVERLAY_LOW).toBe(0.3)
    expect(alignmentOverlay(0.7, 0.3)).toBe('high-credibility-off-team')
    expect(alignmentOverlay(0.3, 0.7)).toBe('on-team-weak')
  })
  it('T84 rankClaims order is unchanged across alignment 0 / 0.5 / 1 / null', () => {
    const orders = [0, 0.5, 1, null].map((al) => {
      const g = graph({
        a: { rec: { math: full(0.9, 0.9, al, 0.1) } },
        b: { rec: { math: full(0.6, 0.9, al, 0.1) } },
        c: { rec: { math: full(0.3, 0.9, al, 0.1) } },
      })
      const cs = ['c', 'a', 'b'].map((id) => createClaim({ id: `k${id}`, text: 't', domains: ['math'], sourceId: id, credential: 'anecdote' }))
      return rankClaims(g, cs).map((r) => r.claimId)
    })
    for (const o of orders) expect(o).toEqual(['ka', 'kb', 'kc'])
  })
  it('T68 defaults: RANK_ALPHA=0.7 and CARE_GATE_THRESHOLD=0.1 apply with no options', () => {
    expect(RANK_ALPHA).toBe(0.7)
    expect(CARE_GATE_THRESHOLD).toBe(0.1)
    const g = graph({
      ok: { rec: { math: full(0.5, 0.1, null, 0) } },
      low: { rec: { math: full(0.5, 0.09, null, 0) } },
    })
    expect(rankClaim(g, claim('rct', ['math'], 'ok')).rank as number).toBeCloseTo(0.7 * 1 + 0.3 * 0.5, 4)
    expect(trustScore(g, 'low', 'math').consulted).toBe(false)
  })
  it('T23 rankClaim on an orphan claim (removed source) does not throw', () => {
    const r = rankClaim(graph({}), claim('anecdote', ['math'], 'gone'))
    expect(r.trust).toBe(0)
    expect(r.rank as number).toBeCloseTo(0.21, 4)
  })
})
