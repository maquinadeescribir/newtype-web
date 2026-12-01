import { beforeEach, describe, expect, it, vi } from 'vitest'
import { selectGraph, useTrustGraphStore } from './useTrustGraphStore'
import { trustScore } from '../services/trust'
import { TrustGraphError } from '../types/trust'

const s = () => useTrustGraphStore.getState()
const code = (fn: () => unknown): string | undefined => {
  try {
    fn()
  } catch (e) {
    return e instanceof TrustGraphError ? e.code : 'other'
  }
  return undefined
}

beforeEach(() => {
  localStorage.clear()
  s().reset()
})

describe('useTrustGraphStore (AC-4)', () => {
  it('T22 self is implicit: no stored self person; edges from self allowed', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    expect(s().people['me']).toBeUndefined()
    expect(() => s().addEdge({ id: 'e1', from: 'me', to: 'dad', domain: 'math', weight: 0.9 })).not.toThrow()
    expect(code(() => s().removePerson('me'))).toBe('cannot-remove-self')
    expect(code(() => s().addPerson({ id: 'me', name: 'Me' }))).toBe('duplicate-id')
  })
  it('T23 addPerson rejects duplicates', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    expect(code(() => s().addPerson({ id: 'dad', name: 'Dad2' }))).toBe('duplicate-id')
  })
  it('T24 setDomainRecord merges and validates', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setDomainRecord('dad', 'math', { competence: 0.9 })
    s().setDomainRecord('dad', 'math', { care: 0.8 })
    expect(s().people['dad'].domains['math']).toMatchObject({ competence: 0.9, care: 0.8, uncertainty: 1 })
    expect(code(() => s().setDomainRecord('dad', 'math', { care: 3 }))).toBe('axis-out-of-range')
    expect(code(() => s().setDomainRecord('ghost', 'math', {}))).toBe('unknown-person')
  })
  it('T25 recordDirectEvidence targets (person, domain): count+1, uncertainty down', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setDomainRecord('dad', 'math', { competence: 0.9, uncertainty: 0.5 })
    s().recordDirectEvidence('dad', 'math')
    const r = s().people['dad'].domains['math']
    expect(r.directEvidenceCount).toBe(1)
    expect(r.uncertainty).toBeLessThan(0.5)
  })
  it('T26 recordDirectEvidence creates record for a new domain; other domains untouched', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setDomainRecord('dad', 'history', { competence: 0.5 })
    s().recordDirectEvidence('dad', 'math')
    expect(s().people['dad'].domains['math'].directEvidenceCount).toBe(1)
    expect(s().people['dad'].domains['history'].directEvidenceCount).toBe(0)
    expect(code(() => s().recordDirectEvidence('ghost', 'math'))).toBe('unknown-person')
  })
  it('T27 setReferral: valid, self-edge and unknown referrer rejected, null clears', () => {
    s().addPerson({ id: 'grandpa', name: 'G' })
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setReferral('dad', { via: 'grandpa', weight: 0.9, axis: 'alignment' })
    expect(s().people['dad'].referral).toEqual({ via: 'grandpa', weight: 0.9, axis: 'alignment' })
    expect(code(() => s().setReferral('dad', { via: 'dad', weight: 0.5, axis: 'care' }))).toBe('self-edge')
    expect(code(() => s().setReferral('dad', { via: 'nobody', weight: 0.5, axis: 'care' }))).toBe('unknown-person')
    expect(code(() => s().setReferral('dad', { via: 'grandpa', weight: 2, axis: 'care' }))).toBe('axis-out-of-range')
    s().setReferral('dad', null)
    expect(s().people['dad'].referral).toBeNull()
  })
  it('T28 addEdge validates endpoints and ids; removePerson cascades', () => {
    s().addPerson({ id: 'a', name: 'A' })
    s().addPerson({ id: 'b', name: 'B' })
    s().setReferral('b', { via: 'a', weight: 0.5, axis: 'care' })
    s().addEdge({ id: 'e1', from: 'a', to: 'b', domain: 'math', weight: 0.5 })
    expect(code(() => s().addEdge({ id: 'e1', from: 'a', to: 'b', domain: 'math', weight: 0.5 }))).toBe('duplicate-id')
    expect(code(() => s().addEdge({ id: 'e2', from: 'a', to: 'zzz', domain: 'math', weight: 0.5 }))).toBe('unknown-person')
    s().removePerson('a')
    expect(s().edges['e1']).toBeUndefined()
    expect(s().people['b'].referral).toBeNull()
  })
  it('T29 claims: add/remove/duplicate', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().addClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 'dad' })
    expect(code(() => s().addClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 'dad' }))).toBe('duplicate-id')
    s().removeClaim('c')
    expect(s().claims['c']).toBeUndefined()
  })
  it('T30 persists under saw-trust-graph v1 only; never touches saw-state', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    const raw = localStorage.getItem('saw-trust-graph')
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw as string) as { version: number; state: Record<string, unknown> }
    expect(parsed.version).toBe(1)
    expect(Object.keys(parsed.state).sort()).toEqual(['claims', 'edges', 'people'])
    expect(localStorage.getItem('saw-state')).toBeNull()
  })
  it('migrate tolerates garbage persisted state', async () => {
    localStorage.setItem('saw-trust-graph', JSON.stringify({ version: 0, state: { people: 'x', edges: null } }))
    await useTrustGraphStore.persist.rehydrate()
    expect(s().people).toEqual({})
    expect(s().edges).toEqual({})
    expect(s().claims).toEqual({})
  })
  it('round trip: store data feeds the pure engine', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setDomainRecord('dad', 'math', { competence: 0.9, care: 0.9, alignment: 0.8, uncertainty: 0.15 })
    expect(trustScore(selectGraph(s()), 'dad', 'math').score).toBeCloseTo(0.765, 4)
  })
})

describe('hardening: store (BSA coverage gaps)', () => {
  const persistKey = 'saw-trust-graph'
  const seed = () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().addPerson({ id: 'amy', name: 'Amy' })
    s().setDomainRecord('dad', 'math', { competence: 0.9, care: 0.8, alignment: 0.7, uncertainty: 0.15 })
    s().setDomainRecord('dad', 'history', { competence: 0.3, care: 0.2, alignment: 0.5, uncertainty: 0.4 })
    s().setDomainRecord('dad', 'music/hip-hop', { competence: 0.02, care: 0.02, alignment: null, uncertainty: 0.9 })
    s().setReferral('amy', { via: 'dad', weight: 0.6, axis: 'alignment' })
    s().addEdge({ id: 'e1', from: 'me', to: 'dad', domain: 'math', weight: 0.9 })
    s().addClaim({ id: 'c1', text: 't', domains: ['math'], sourceId: 'dad', credential: 'rct' })
  }

  it('T06 setReferral stores exact shape; invalid axis / weight out of range rejected', () => {
    s().addPerson({ id: 'a', name: 'A' })
    s().addPerson({ id: 'b', name: 'B' })
    s().setReferral('a', { via: 'b', weight: 0.5, axis: 'competence' })
    expect(s().people['a'].referral).toEqual({ via: 'b', weight: 0.5, axis: 'competence' })
    expect(code(() => s().setReferral('a', { via: 'b', weight: 0.5, axis: 'bogus' as never }))).toBeDefined()
    expect(code(() => s().setReferral('a', { via: 'b', weight: 1.5, axis: 'care' }))).toBe('axis-out-of-range')
    expect(code(() => s().setReferral('a', { via: 'b', weight: -0.1, axis: 'care' }))).toBe('axis-out-of-range')
    expect(s().people['a'].referral).toEqual({ via: 'b', weight: 0.5, axis: 'competence' })
  })
  it('T11 dad fixture round-trips through the store with alignment:null preserved', () => {
    seed()
    const d = s().people['dad'].domains
    expect(d['math']).toMatchObject({ competence: 0.9, care: 0.8, alignment: 0.7, uncertainty: 0.15 })
    expect(d['history']).toMatchObject({ competence: 0.3, care: 0.2, alignment: 0.5, uncertainty: 0.4 })
    expect(d['music/hip-hop']).toMatchObject({ competence: 0.02, care: 0.02, alignment: null, uncertainty: 0.9 })
  })
  it('T23 removePerson keeps claims from the removed source', () => {
    seed()
    s().removePerson('dad')
    expect(s().claims['c1']).toBeDefined()
    expect(s().claims['c1'].sourceId).toBe('dad')
  })
  it('T27 saw-state is byte-identical before/after trust-graph ops', () => {
    const before = '{"state":{"x":1},"version":0}'
    localStorage.setItem('saw-state', before)
    seed()
    s().removePerson('amy')
    s().removeClaim('c1')
    s().reset()
    expect(localStorage.getItem('saw-state')).toBe(before)
  })
  it('T28 rehydrate round-trip deep-equals state incl. alignment:null and referral', async () => {
    seed()
    const snap = JSON.parse(JSON.stringify({ people: s().people, edges: s().edges, claims: s().claims }))
    const raw = localStorage.getItem(persistKey) as string
    s().reset()
    localStorage.setItem(persistKey, raw)
    await useTrustGraphStore.persist.rehydrate()
    expect({ people: s().people, edges: s().edges, claims: s().claims }).toEqual(snap)
    expect(s().people['dad'].domains['music/hip-hop'].alignment).toBeNull()
    expect(s().people['amy'].referral).toEqual({ via: 'dad', weight: 0.6, axis: 'alignment' })
  })
  it('T29 corrupted JSON in storage -> empty graph, no throw', async () => {
    localStorage.setItem(persistKey, '{not json')
    await expect(useTrustGraphStore.persist.rehydrate()).resolves.not.toThrow()
    expect(s().people).toEqual({})
    expect(s().edges).toEqual({})
    expect(s().claims).toEqual({})
  })
  it('T30 no network: fetch / XHR / sendBeacon are never called', () => {
    const f = vi.fn()
    const origFetch = globalThis.fetch
    globalThis.fetch = f as unknown as typeof fetch
    const xhr = vi.spyOn(XMLHttpRequest.prototype, 'send')
    const beacon = vi.fn()
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    seed()
    s().recordDirectEvidence('dad', 'math')
    s().removePerson('amy')
    expect(f).toHaveBeenCalledTimes(0)
    expect(xhr).toHaveBeenCalledTimes(0)
    expect(beacon).toHaveBeenCalledTimes(0)
    xhr.mockRestore()
    globalThis.fetch = origFetch
  })
  it('T51 store exposes no global trust accessor', () => {
    expect('globalTrust' in s()).toBe(false)
  })

  it('AC-5 rehydrate: v1 garbage (people: 5) yields a sane store', async () => {
    localStorage.setItem(persistKey, JSON.stringify({ version: 1, state: { people: 5, edges: 'x', claims: [] } }))
    await useTrustGraphStore.persist.rehydrate()
    expect(s().people).toEqual({})
    expect(s().edges).toEqual({})
    expect(s().claims).toEqual({})
  })
  it('AC-5 rehydrate: person without domains is coerced to {}; invalid entries dropped', async () => {
    localStorage.setItem(
      persistKey,
      JSON.stringify({
        version: 1,
        state: {
          people: { dad: { id: 'dad', name: 'Dad' }, bad: 7, nameless: { id: 'n' } },
          edges: {
            e1: { id: 'e1', from: 'me', to: 'dad', domain: 'math', weight: 0.9 },
            e2: { id: 'e2', from: 'me', to: 'ghost', domain: 'math', weight: 0.9 },
            e3: 'junk',
          },
          claims: { c1: { id: 'c1', text: 't', domains: ['math'], sourceId: 'dad' }, c2: { id: 'c2' } },
        },
      }),
    )
    await useTrustGraphStore.persist.rehydrate()
    expect(Object.keys(s().people)).toEqual(['dad'])
    expect(s().people['dad'].domains).toEqual({})
    expect(Object.keys(s().edges)).toEqual(['e1'])
    expect(Object.keys(s().claims)).toEqual(['c1'])
    expect(() => trustScore(selectGraph(s()), 'dad', 'math')).not.toThrow()
  })
  it('AC-5 addClaim rejects unknown source person (me allowed)', () => {
    expect(code(() => s().addClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 'ghost' }))).toBe('unknown-person')
    expect(code(() => s().addClaim({ id: 'c', text: 't', domains: ['math'], sourceId: 'me' }))).toBeUndefined()
  })
  it('AC-5 addEdge / addClaim reject unknown domain ids', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    expect(code(() => s().addEdge({ id: 'e', from: 'me', to: 'dad', domain: 'nope', weight: 0.5 }))).toBe('invalid-domain')
    expect(code(() => s().addClaim({ id: 'c', text: 't', domains: ['nope'], sourceId: 'dad' }))).toBe('invalid-domain')
    expect(s().edges['e']).toBeUndefined()
    expect(s().claims['c']).toBeUndefined()
  })
  it('setDomainRecord ignores explicit undefined keys (uncertainty / competence kept)', () => {
    s().addPerson({ id: 'dad', name: 'Dad' })
    s().setDomainRecord('dad', 'math', { competence: 0.9, uncertainty: 0.15 })
    s().setDomainRecord('dad', 'math', { uncertainty: undefined, competence: undefined, care: 0.5 })
    const r = s().people['dad'].domains['math']
    expect(r.uncertainty).toBe(0.15)
    expect(r.competence).toBe(0.9)
    expect(r.care).toBe(0.5)
  })
  it('AC-9 self-referral via me is accepted and computes (not silently ignored)', () => {
    s().addPerson({ id: 'x', name: 'X' })
    s().setReferral('x', { via: 'me', weight: 0.8, axis: 'alignment' })
    const t = trustScore(selectGraph(s()), 'x', 'math')
    expect(t.score).toBeCloseTo(0.4, 4)
  })
})
