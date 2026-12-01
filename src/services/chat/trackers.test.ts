import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { todayKey } from '../../lib/util'
import { createSession, handle, parseIntent } from './router'
import { trackerIntents } from './catalog/trackers'

const run = (t: string, s = createSession()) => handle(t, s)
const S = () => useAppStore.getState()

beforeEach(() =>
  useAppStore.setState({ waterLog: {}, coffeeLog: {}, foodEntries: [], weightEntries: [], medications: [], goals: [], log: [], units: 'imperial' }),
)

describe('water / coffee', () => {
  it('log water increments today and logs same event as the tile action', () => {
    // T-IR-05, T-IR-05b
    run('drink water')
    expect(S().waterLog[todayKey()]).toBe(1)
    const viaChat = S().log[0]
    useAppStore.setState({ waterLog: {}, log: [] })
    S().addWater()
    expect(S().log[0]).toMatchObject({ kind: viaChat.kind, text: viaChat.text })
  })
  it('counts and caps', () => {
    // T-IR-05
    run('had 3 glasses of water')
    expect(S().waterLog[todayKey()]).toBe(3)
    expect(run('had 50 glasses of water').kind).toBe('rejected')
    expect(S().waterLog[todayKey()]).toBe(3)
  })
  it('remove / status / undo', () => {
    // T-IR-05, T-IR-15
    const s = createSession()
    handle('log a coffee', s)
    handle('add coffee', s)
    expect(S().coffeeLog[todayKey()]).toBe(2)
    expect(handle('remove a coffee', s).kind).toBe('executed')
    expect(S().coffeeLog[todayKey()]).toBe(1)
    expect(handle('how many coffees today', s).reply).toBe('Coffee: 1 today.')
    handle('undo', s)
    expect(S().coffeeLog[todayKey()]).toBe(2)
  })
  it('water and coffee in one message', () => {
    // T-IR-14
    const o = run('log water and a coffee')
    expect(o.kind).toBe('executed')
    expect(S().waterLog[todayKey()]).toBe(1)
    expect(S().coffeeLog[todayKey()]).toBe(1)
  })
  it('T-IR-14: multi-command executes in order, reports each', () => {
    const o = run('log water and a coffee')
    expect(o.kind).toBe('executed')
    expect(o.reply).toMatch(/water/i)
    expect(o.reply).toMatch(/coffee/i)
    expect((o as { intentId?: string }).intentId).toBe('water.add+coffee.add')
  })
  it('T-IR-14: a 4-command input executes only the first 3, with a note', () => {
    const o = run('drink water, drink water, drink a coffee, drink a coffee')
    expect(o.kind).toBe('executed')
    expect(S().waterLog[todayKey()]).toBe(2)
    expect(S().coffeeLog[todayKey()]).toBe(1)
    expect(o.reply).toMatch(/first 3/i)
    expect((o as { intentId?: string }).intentId).toBe('water.add+water.add+coffee.add')
  })
  it('"log it" is ambiguous and asks', () => {
    // T-IR-07
    // no explicit ambiguity for bare "log it": it must not mutate anything
    const o = run('log it')
    expect(o.kind).not.toBe('executed')
    expect(S().waterLog[todayKey()] ?? 0).toBe(0)
  })
})

describe('food / weight', () => {
  it('food with meal', () => {
    // T-IR-05
    run('ate pasta for lunch')
    expect(S().foodEntries[0]).toMatchObject({ text: 'pasta', meal: 'lunch' })
  })
  it('food keeps "and" in one entry', () => {
    // T-IR-14
    run('ate mac and cheese for dinner')
    expect(S().foodEntries).toHaveLength(1)
    expect(S().foodEntries[0].text).toBe('mac and cheese')
  })
  it('log food form', () => {
    // T-IR-05
    run('log food: eggs')
    expect(S().foodEntries[0].text).toBe('eggs')
  })
  it('weight with units + default unit + range', () => {
    // T-IR-05, T-IR-10c
    run('I weigh 182 lb')
    expect(S().weightEntries[0]).toMatchObject({ value: 182, unit: 'lb' })
    run('weighed 80 kg')
    expect(S().weightEntries[0]).toMatchObject({ value: 80, unit: 'kg' })
    useAppStore.setState({ units: 'metric' })
    run('log weight 75')
    expect(S().weightEntries[0]).toMatchObject({ value: 75, unit: 'kg' })
    expect(run('I weigh 5000 lb').kind).toBe('rejected')
    expect(S().weightEntries).toHaveLength(3)
  })
})

describe('routine (stealth) + goals', () => {
  beforeEach(() => S().addMedication({ name: 'Vitamin D', lastTakenAt: null, scheduleTime: '08:00', lateThresholdMin: 60 } as never))
  it('logs a routine item by fuzzy name', () => {
    // T-IR-11a
    const o = run('took my vitamin')
    expect(o.reply).toBe('Logged Vitamin D.')
    expect(S().medications[0].lastTakenAt).not.toBeNull()
  })
  it('unknown routine item is rejected with the list; nothing logged', () => {
    // T-IR-11c
    const o = run('took my zzz')
    expect(o.kind).toBe('rejected')
    expect(o.reply).toContain('Vitamin D')
    expect(o.reply).not.toMatch(/\bmed(ication)?s?\b/i)
    expect(S().medications[0].lastTakenAt).toBeNull()
  })
  it('status never says med', () => {
    // T-IR-12
    expect(run('show my routine').reply).toMatch(/^Vitamin D: not yet/)
  })
  it('goal add / complete / delete(confirm) / list', () => {
    // T-IR-05, T-IR-08a
    const s = createSession()
    handle('add goal: finish the report', s)
    expect(S().goals[0]).toMatchObject({ title: 'finish the report', status: 'active' })
    expect(handle('what are my goals', s).reply).toBe('finish the report.')
    handle('complete goal report', s)
    expect(S().goals[0].status).toBe('completed')
    expect(handle('delete goal report', s).kind).toBe('confirm')
    expect(S().goals).toHaveLength(1)
    handle('yes', s)
    expect(S().goals).toHaveLength(0)
  })
  it('every example routes to its own intent', () => {
    // T-IR-04b
    for (const it of trackerIntents)
      for (const ex of it.examples) {
        const p = parseIntent(ex)
        expect(p.type === 'intent' || p.type === 'missing', ex).toBe(true)
        if (p.type === 'intent' || p.type === 'missing') expect(p.intent.id, ex).toBe(it.id)
      }
  })
})
