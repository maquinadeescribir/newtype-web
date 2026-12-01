import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { ALL_TILE_TYPES } from '../../types'
import { INTENTS } from './catalog'
import { MOCK_TILES, PANEL_TILES } from './catalog/core'
import { createSession, handle, parseIntent } from './router'

beforeEach(() => useAppStore.setState({ activePanel: null, waterLog: {}, coffeeLog: {} } as never))

describe('tile coverage meta', () => {
  it('every TileType has a real intent or is declared mock', () => {
    // T-IR-04a
    const real = new Set(INTENTS.flatMap((i) => i.tiles))
    const missing = ALL_TILE_TYPES.filter((t) => !real.has(t) && !MOCK_TILES.includes(t))
    expect(missing).toEqual([])
    expect(ALL_TILE_TYPES.length).toBe(41)
  })
  it('every panel tile maps to a navigation intent', () => {
    // T-IR-04a
    for (const t of Object.keys(PANEL_TILES)) expect(INTENTS.find((i) => i.id === 'nav.open')!.tiles).toContain(t)
  })
  it('intent ids are unique and every example routes to a known intent', () => {
    // T-IR-04b
    expect(new Set(INTENTS.map((i) => i.id)).size).toBe(INTENTS.length)
    for (const i of INTENTS) expect(i.examples.length, i.id).toBeGreaterThan(0)
  })
  it('every example resolves to its own intent (or a clarify/missing from it)', () => {
    // T-IR-04b
    useAppStore.getState().addMedication({ name: 'Vitamin D', lastTakenAt: null, scheduleTime: '08:00', lateThresholdMin: 60 } as never)
    for (const i of INTENTS)
      for (const ex of i.examples) {
        const p = parseIntent(ex)
        if (p.type === 'intent' || p.type === 'missing') expect(p.intent.id, ex).toBe(i.id)
        else if (p.type === 'ambiguous') expect(i.id, ex).toBe('log.ambiguous')
        else throw new Error(`${ex} -> ${p.type}`)
      }
  })
})

describe('core intents', () => {
  it('open panel', () => {
    // T-IR-nav
    handle('open the food log', createSession())
    expect(useAppStore.getState().activePanel).toBe('food')
    handle('open trending', createSession())
    expect(useAppStore.getState().activePanel).toBe('community:trending')
  })
  it('mock tile says so and mutates nothing', () => {
    // T-IR-13
    const r = handle('open breathing', createSession())
    expect(r.reply).toMatch(/isn't available in chat yet/)
    expect(useAppStore.getState().activePanel).toBeNull()
  })
  it('"log it" asks instead of guessing', () => {
    // T-IR-07
    const r = handle('log it', createSession())
    expect(r.kind).toBe('clarify')
    expect(useAppStore.getState().waterLog).toEqual({})
  })
  it('T-IR-ctx: nothing logged yet -> "Nothing logged yet."', () => {
    useAppStore.setState({ log: [], lastActivity: '', lastActivityAt: null } as never)
    expect(handle('what was I doing?', createSession()).reply).toBe('Nothing logged yet.')
  })
  it('self-context answer is short and stealth', () => {
    // T-IR-ctx, T-IR-12
    const r = handle('what was I doing', createSession())
    expect(r.reply.length).toBeLessThanOrEqual(280)
    expect(r.reply).not.toMatch(/\bmed(ication)?s?\b/i)
  })
})
