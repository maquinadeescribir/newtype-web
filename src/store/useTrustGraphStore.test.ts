import { beforeEach, describe, expect, it } from 'vitest'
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
