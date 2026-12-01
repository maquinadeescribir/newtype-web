import { describe, it, expect, vi } from 'vitest'
import { DEFAULT_TAXONOMY } from '../constants/domains'
import {
  domainDistance,
  domainSimilarity,
  getAncestors,
  getNearestDomain,
  resolveDomain,
  NOOP_FALLBACK,
} from './domains'
import type { DomainFallbackResolver } from '../types/trust'

const TAX = DEFAULT_TAXONOMY

describe('taxonomy (AC-3)', () => {
  it('T12 contains required ids, unique, kebab with / separator', () => {
    const ids = TAX.map((d) => d.id)
    for (const id of ['math', 'history', 'music', 'music/hip-hop', 'music/jazz', 'health', 'politics', 'finance']) {
      expect(ids).toContain(id)
    }
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/)
  })
  it('is a tree: every parent exists, no cycles', () => {
    const ids = new Set(TAX.map((d) => d.id))
    for (const d of TAX) {
      if (d.parent !== null) expect(ids.has(d.parent)).toBe(true)
      expect(getAncestors(d.id, TAX)).not.toContain(d.id)
    }
  })
  it('getAncestors lists parents nearest-first and tolerates cycles / unknowns', () => {
    expect(getAncestors('music/hip-hop', TAX)).toEqual(['music'])
    expect(getAncestors('math', TAX)).toEqual([])
    expect(getAncestors('nope', TAX)).toEqual([])
    const cyc = [
      { id: 'a', name: 'a', parent: 'b', tags: [] },
      { id: 'b', name: 'b', parent: 'a', tags: [] },
    ]
    expect(getAncestors('a', cyc)).toEqual(['b'])
  })
  it('T13 distance same = 0', () => expect(domainDistance('math', 'math')).toBe(0))
  it('T14 parent<->child = 1, symmetric', () => {
    expect(domainDistance('music', 'music/hip-hop')).toBe(1)
    expect(domainDistance('music/hip-hop', 'music')).toBe(1)
  })
  it('T15 different trees = Infinity', () => {
    expect(domainDistance('math', 'music/hip-hop')).toBe(Infinity)
    expect(domainDistance('math', 'unknown-x')).toBe(Infinity)
  })
  it('siblings distance 2; similarity 1 / .5 / .25 / 0, symmetric', () => {
    expect(domainDistance('music/jazz', 'music/hip-hop')).toBe(2)
    expect(domainSimilarity('math', 'math')).toBe(1)
    expect(domainSimilarity('music', 'music/hip-hop')).toBe(0.5)
    expect(domainSimilarity('music/hip-hop', 'music')).toBe(0.5)
    expect(domainSimilarity('music/jazz', 'music/hip-hop')).toBe(0.25)
    expect(domainSimilarity('math', 'music/hip-hop')).toBe(0)
  })
  it('getNearestDomain prefers exact, then closest, ignores unrelated', () => {
    expect(getNearestDomain('music/hip-hop', ['music', 'music/hip-hop'], TAX)?.domainId).toBe('music/hip-hop')
    expect(getNearestDomain('music/hip-hop', ['music/jazz', 'music'], TAX)).toEqual({
      domainId: 'music',
      distance: 1,
      similarity: 0.5,
    })
    expect(getNearestDomain('math', ['music', 'history'], TAX)).toBeNull()
    expect(getNearestDomain('math', [], TAX)).toBeNull()
  })
})

describe('resolveDomain (AC-3/AC-4)', () => {
  it('T16 case/whitespace-insensitive exact', () => {
    const want = { domainId: 'math', method: 'exact', confidence: 1 }
    expect(resolveDomain('math', TAX)).toEqual(want)
    expect(resolveDomain('Math ', TAX)).toEqual(want)
  })
  it('resolves tags/aliases', () => {
    expect(resolveDomain('Rap', TAX)).toEqual({ domainId: 'music/hip-hop', method: 'tag', confidence: 1 })
  })
  it('T17 unresolved without fallback, no throw, no guess', () => {
    expect(resolveDomain('quantum basketweaving', TAX)).toEqual({
      domainId: null,
      method: 'unresolved',
      confidence: 0,
    })
  })
  it('T18 NOOP_FALLBACK returns null; interface is usable', () => {
    expect(NOOP_FALLBACK.resolve('x', TAX)).toBeNull()
    const f: DomainFallbackResolver = NOOP_FALLBACK
    expect(typeof f.resolve).toBe('function')
  })
  it('T19 fallback used when no built-in match', () => {
    const resolve = vi.fn().mockReturnValue({ domainId: 'math', confidence: 0.4 })
    const r = resolveDomain('quantum basketweaving', TAX, { resolve })
    expect(r).toEqual({ domainId: 'math', method: 'fallback', confidence: 0.4 })
    expect(resolve).toHaveBeenCalledTimes(1)
    expect(resolve.mock.calls[0][0]).toBe('quantum basketweaving')
  })
  it('T20 built-in match: fallback NOT called', () => {
    const resolve = vi.fn().mockReturnValue({ domainId: 'health', confidence: 1 })
    resolveDomain('math', TAX, { resolve })
    resolveDomain('rap', TAX, { resolve })
    expect(resolve).not.toHaveBeenCalled()
  })
  it('T21 fallback naming unknown domain (or bad confidence) -> unresolved', () => {
    const bad = { resolve: () => ({ domainId: 'astrology', confidence: 0.9 }) }
    expect(resolveDomain('zzz', TAX, bad).method).toBe('unresolved')
    const nan = { resolve: () => ({ domainId: 'math', confidence: NaN }) }
    expect(resolveDomain('zzz', TAX, nan).method).toBe('unresolved')
    const nul = { resolve: () => null }
    expect(resolveDomain('zzz', TAX, nul).domainId).toBeNull()
  })
})
