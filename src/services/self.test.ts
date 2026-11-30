import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  buildSelfContext,
  renderMonologue,
  LOG_CAP,
  SELF_LOG_WINDOW,
  type SelfInput,
} from './self'
import type { CharacterState, DayPart, Goal, LogEntry, Medication, Timer } from '../types'

const NOW = 1_700_000_000_000

function mkLog(n: number): LogEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    id: 'e' + i,
    at: NOW - i * 60_000,
    kind: 'app' as const,
    text: 'ev' + i,
  }))
}

const base: SelfInput = {
  log: [],
  characterState: 'idle',
  lastActivity: '',
  lastActivityAt: null,
  dayPart: 'morning',
  goals: [],
  timers: [],
  medications: [],
}

const DAY_PARTS: DayPart[] = ['morning', 'ready', 'commuteTo', 'work', 'commuteFrom', 'evening', 'off']
const STATES: CharacterState[] = ['idle', 'listening', 'thinking', 'working', 'speaking', 'checking-in', 'alert']

const goal = (title: string, priority: 1 | 2 | 3, status: Goal['status'], createdAt = 1): Goal => ({
  id: title,
  title,
  why: '',
  priority,
  status,
  actionSuggestion: '',
  createdAt,
})

const timer = (label: string, status: Timer['status']): Timer => ({
  id: label,
  label,
  type: 'countdown',
  color: '#fff',
  status,
  durationMs: 1000,
  remainingMs: 1000,
  elapsedMs: 0,
  lastTickAt: NOW,
  createdAt: NOW,
})

const BAD = /undefined|null|NaN|\[object Object\]/

const full: SelfInput = {
  ...base,
  log: mkLog(4),
  characterState: 'working',
  lastActivity: 'report draft',
  lastActivityAt: NOW - 120_000,
  dayPart: 'work',
  goals: [goal('Ship sprint', 1, 'active')],
  timers: [timer('report draft', 'running')],
}

afterEach(() => vi.useRealTimers())

describe('buildSelfContext Q1/Q2', () => {
  it('T01 persona + generic user', () => {
    const c = buildSelfContext(base, NOW)
    expect(c.who.persona).toBe('Saw')
    expect(typeof c.who.user).toBe('string')
    expect(c.who.user.length).toBeGreaterThan(0)
  })
  it('T02 userName', () => expect(buildSelfContext({ ...base, userName: 'Andre' }, NOW).who.user).toBe('Andre'))
  it('T03 blank userName falls back', () => {
    expect(buildSelfContext({ ...base, userName: '   ' }, NOW).who.user.trim().length).toBeGreaterThan(0)
  })
  it('T04 all dayParts labelled, distinct', () => {
    const labels = DAY_PARTS.map((d) => {
      const c = buildSelfContext({ ...base, dayPart: d }, NOW)
      expect(c.where.dayPart).toBe(d)
      expect(c.where.dayPartLabel.length).toBeGreaterThan(0)
      return c.where.dayPartLabel
    })
    expect(new Set(labels).size).toBe(7)
  })
  it('T05 bogus dayPart', () => {
    const c = buildSelfContext({ ...base, dayPart: 'bogus' as unknown as DayPart }, NOW)
    expect(c.where.dayPartLabel.length).toBeGreaterThan(0)
  })
  it('T06 location null', () => expect(buildSelfContext(base, NOW).where.location).toBeNull())
  it('T07 location given', () => expect(buildSelfContext({ ...base, location: 'Home' }, NOW).where.location).toBe('Home'))
})

describe('buildSelfContext Q3', () => {
  it('T10 states', () => {
    for (const s of STATES) expect(buildSelfContext({ ...base, characterState: s }, NOW).doing.state).toBe(s)
  })
  it('T11 activity', () => expect(buildSelfContext({ ...base, lastActivity: 'report draft' }, NOW).doing.activity).toBe('report draft'))
  it('T12 empty activity → null', () => expect(buildSelfContext(base, NOW).doing.activity).toBeNull())
  it('T13 only running timers', () => {
    const timers = [timer('a', 'running'), timer('b', 'paused'), timer('c', 'expired')]
    expect(buildSelfContext({ ...base, timers }, NOW).doing.activeTimers).toEqual(['a'])
  })
  it('T14 no timers', () => expect(buildSelfContext(base, NOW).doing.activeTimers).toEqual([]))
})

describe('buildSelfContext Q4', () => {
  it('T20 empty log', () => expect(buildSelfContext(base, NOW).was.entries).toEqual([]))
  it('T21 newest-first, fields preserved', () => {
    const log = mkLog(3)
    const e = buildSelfContext({ ...base, log }, NOW).was.entries
    expect(e.map((x) => x.text)).toEqual(['ev0', 'ev1', 'ev2'])
    e.forEach((x, i) => expect(x).toEqual({ at: log[i].at, kind: log[i].kind, text: log[i].text }))
  })
  it('T22 exactly window', () => {
    expect(buildSelfContext({ ...base, log: mkLog(SELF_LOG_WINDOW) }, NOW).was.entries).toHaveLength(SELF_LOG_WINDOW)
  })
  it('T23 window+1 drops oldest', () => {
    const e = buildSelfContext({ ...base, log: mkLog(SELF_LOG_WINDOW + 1) }, NOW).was.entries
    expect(e).toHaveLength(SELF_LOG_WINDOW)
    expect(e[e.length - 1].text).toBe('ev' + (SELF_LOG_WINDOW - 1))
  })
  it('T24 LOG_CAP entries fast', () => {
    const t0 = performance.now()
    const c = buildSelfContext({ ...base, log: mkLog(LOG_CAP) }, NOW)
    expect(c.was.entries).toHaveLength(SELF_LOG_WINDOW)
    expect(renderMonologue(c).length).toBeGreaterThan(0)
    expect(performance.now() - t0).toBeLessThan(50)
  })
  it('T25 LOG_CAP is 300', () => expect(LOG_CAP).toBe(300))
  it('T26 frozen input not mutated', () => {
    const log = mkLog(5).map((e) => Object.freeze(e))
    Object.freeze(log)
    const ids = log.map((e) => e.id)
    expect(() => buildSelfContext({ ...base, log }, NOW)).not.toThrow()
    expect(log.map((e) => e.id)).toEqual(ids)
  })
  it('T27 kinds preserved', () => {
    const kinds = ['timer', 'goal', 'scroll', 'character'] as const
    const log: LogEntry[] = kinds.map((k, i) => ({ id: 'k' + i, at: NOW - i, kind: k, text: k }))
    expect(buildSelfContext({ ...base, log }, NOW).was.entries.map((e) => e.kind)).toEqual([...kinds])
  })
  it('T28 lastActivity passthrough', () => {
    const c = buildSelfContext({ ...base, lastActivity: 'x', lastActivityAt: NOW - 120000 }, NOW)
    expect(c.was.lastActivity).toBe('x')
    expect(c.was.lastActivityAt).toBe(NOW - 120000)
  })
  it('T29 empty lastActivity → null', () => {
    const c = buildSelfContext(base, NOW)
    expect(c.was.lastActivity).toBeNull()
    expect(c.was.lastActivityAt).toBeNull()
  })
  it('T30 empty text kept, no undefined in monologue', () => {
    const c = buildSelfContext({ ...base, log: [{ id: 'a', at: NOW, kind: 'app', text: '' }] }, NOW)
    expect(c.was.entries).toHaveLength(1)
    expect(renderMonologue(c)).not.toMatch(BAD)
  })
  it('T31 out-of-order log is sorted by at desc', () => {
    const log = mkLog(4).reverse() // oldest first
    const e = buildSelfContext({ ...base, log }, NOW).was.entries
    expect(e.map((x) => x.text)).toEqual(['ev0', 'ev1', 'ev2', 'ev3'])
    expect(log[0].text).toBe('ev3') // input untouched
  })
})

describe('buildSelfContext Q5', () => {
  it('T40 empty', () => {
    const c = buildSelfContext(base, NOW)
    expect(c.next.goals).toEqual([])
    expect(c.next.upcoming).toEqual([])
  })
  it('T41 active goals by priority', () => {
    const goals = [goal('A', 3, 'active'), goal('B', 1, 'paused'), goal('C', 1, 'completed'), goal('D', 1, 'active')]
    expect(buildSelfContext({ ...base, goals }, NOW).next.goals).toEqual(['D', 'A'])
  })
  it('T42 ties by createdAt', () => {
    const goals = [goal('new', 2, 'active', 20), goal('old', 2, 'active', 10)]
    expect(buildSelfContext({ ...base, goals }, NOW).next.goals).toEqual(['old', 'new'])
  })
  const med = (lastTakenAt: number | null): Medication => ({
    id: 'm',
    name: 'Vitamins',
    scheduleTime: '08:00',
    lastTakenAt,
    lateThresholdMin: 30,
  })
  it('T43 scheduled routine upcoming', () => {
    const u = buildSelfContext({ ...base, medications: [med(null)] }, NOW).next.upcoming
    expect(u.some((s) => s.includes('Vitamins') && s.includes('08:00'))).toBe(true)
  })
  it('T44 done today not upcoming', () => {
    expect(buildSelfContext({ ...base, medications: [med(NOW - 1000)] }, NOW).next.upcoming).toEqual([])
  })
  it('T45 leave time in morning', () => {
    const u = buildSelfContext({ ...base, dayPart: 'morning', leaveTime: '06:30' }, NOW).next.upcoming
    expect(u.some((s) => s.includes('06:30'))).toBe(true)
  })
  it('T46 leave time hidden in evening', () => {
    const u = buildSelfContext({ ...base, dayPart: 'evening', leaveTime: '06:30' }, NOW).next.upcoming
    expect(u.some((s) => s.includes('06:30'))).toBe(false)
  })
  it('T47 empty actionSuggestion', () => {
    const g = { ...goal('G', 1, 'active'), actionSuggestion: '' }
    expect(buildSelfContext({ ...base, goals: [g] }, NOW).next.goals).toEqual(['G'])
  })
})

describe('renderMonologue', () => {
  it('T50 includes the facts', () => {
    const m = renderMonologue(buildSelfContext(full, NOW))
    const c = buildSelfContext(full, NOW)
    expect(typeof m).toBe('string')
    for (const s of ['Ship sprint', 'report draft', c.where.dayPartLabel, 'ev0']) expect(m).toContain(s)
  })
  it('T51 fixed section order, one line each', () => {
    const c = buildSelfContext(full, NOW)
    const lines = renderMonologue(c).split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(5)
    expect(lines[0]).toContain('Saw')
    expect(lines[1]).toContain(c.where.dayPartLabel)
    expect(lines[2]).toMatch(/^I am working/)
    expect(lines[3]).toMatch(/^I was/)
    expect(lines[4]).toMatch(/^I am going to/)
  })
  it('T52 deterministic', () => {
    const c = buildSelfContext(full, NOW)
    expect(renderMonologue(c)).toBe(renderMonologue(c))
  })
  it('T53 empty context has placeholders, no junk', () => {
    const m = renderMonologue(buildSelfContext(base, NOW))
    expect(m.length).toBeGreaterThan(0)
    expect(m).not.toMatch(BAD)
    expect(m).toContain('nothing recorded yet')
    expect(m).toContain('nothing planned yet')
  })
  it('T54 bounded size', () => {
    expect(renderMonologue(buildSelfContext({ ...base, log: mkLog(LOG_CAP) }, NOW)).length).toBeLessThanOrEqual(2000)
  })
  it('T54b bounded even with long texts', () => {
    const long = 'x'.repeat(500)
    const log: LogEntry[] = Array.from({ length: LOG_CAP }, (_, i) => ({ id: 'l' + i, at: NOW - i, kind: 'app', text: long }))
    expect(renderMonologue(buildSelfContext({ ...full, log, lastActivity: long }, NOW)).length).toBeLessThanOrEqual(2000)
  })
  it('NF-7 worst case: 5 goals + 5 timers + 5 upcoming + 10 log, 80-char strings', () => {
    const s80 = (c: string) => c.repeat(80)
    const goals = Array.from({ length: 5 }, (_, i) => goal(s80('g') + i, 1, 'active', i))
    const timers = Array.from({ length: 5 }, (_, i) => ({ ...timer(s80('t'), 'running'), id: 't' + i }))
    const medications: Medication[] = Array.from({ length: 5 }, (_, i) => ({
      id: 'm' + i, name: s80('m'), scheduleTime: '08:0' + i, lastTakenAt: null, lateThresholdMin: 30,
    }))
    const log: LogEntry[] = Array.from({ length: 10 }, (_, i) => ({ id: 'w' + i, at: NOW - i, kind: 'app', text: s80('l') }))
    const c = buildSelfContext({ ...base, goals, timers, medications, log, lastActivity: s80('a'), userName: s80('u'), location: s80('p') }, NOW)
    const m = renderMonologue(c)
    expect(m.length).toBeLessThanOrEqual(2000)
    expect(renderMonologue(c)).toBe(m)
    const lines = m.split('\n')
    expect(lines).toHaveLength(5)
    expect(lines[0]).toMatch(/^I am Saw/)
    expect(lines[1]).toMatch(/^I am in/)
    expect(lines[2]).toMatch(/^I am /)
    expect(lines[3]).toMatch(/^I was/)
    expect(lines[4]).toMatch(/^I am going to/)
  })
  it('never leaks undefined/null/NaN/[object Object] from corrupt records', () => {
    const log = [
      { id: 'c1', at: NOW } as unknown as LogEntry,
      { id: 'c2', at: undefined, kind: undefined, text: null } as unknown as LogEntry,
      { id: 'c3', at: NaN, kind: 'app', text: 'ok' } as unknown as LogEntry,
    ]
    const medications = [
      { id: 'm1', lastTakenAt: null, lateThresholdMin: 30 } as unknown as Medication,
      { id: 'm2', name: undefined, scheduleTime: undefined, lastTakenAt: null, lateThresholdMin: 30 } as unknown as Medication,
      { id: 'm3', name: null, scheduleTime: '08:00', lastTakenAt: null, lateThresholdMin: 30 } as unknown as Medication,
    ]
    const goals = [goal('null', 1, 'active'), goal('undefined', 2, 'active', 2), goal('NaN', 3, 'active', 3)]
    const m = renderMonologue(buildSelfContext({ ...base, log, medications, goals }, NOW))
    for (const bad of ['undefined', 'null', 'NaN', '[object Object]']) expect(m).not.toContain(bad)
    expect(m.split('\n')).toHaveLength(5)
  })
  it('non-finite `at` sorts last, input not mutated', () => {
    const log = [
      { id: 'a', at: NaN, kind: 'app', text: 'bad' },
      { id: 'b', at: NOW - 5, kind: 'app', text: 'older' },
      { id: 'c', at: NOW, kind: 'app', text: 'newer' },
    ] as LogEntry[]
    const copy = [...log]
    expect(buildSelfContext({ ...base, log }, NOW).was.entries.map((e) => e.text)).toEqual(['newer', 'older', 'bad'])
    expect(log).toEqual(copy)
  })
  it('T55 newlines/markdown collapsed', () => {
    const log: LogEntry[] = [{ id: 'n', at: NOW, kind: 'app', text: 'a\n**b**' }]
    const m = renderMonologue(buildSelfContext({ ...base, log }, NOW))
    expect(m.split('\n')).toHaveLength(5)
    expect(m).not.toContain('**')
  })
  it('T56 no structural JSON leakage', () => {
    expect(renderMonologue(buildSelfContext(full, NOW))).not.toMatch(/[{}[\]]/)
  })
  it('stealth: never says med/medication', () => {
    const med: Medication = { id: 'm', name: 'Vitamins', scheduleTime: '08:00', lastTakenAt: null, lateThresholdMin: 30 }
    expect(renderMonologue(buildSelfContext({ ...full, medications: [med] }, NOW))).not.toMatch(/\bmed(ication)?s?\b/i)
  })
})

describe('purity', () => {
  it('T60 deterministic with now', () => {
    const a = buildSelfContext(full, NOW)
    expect(a).toEqual(buildSelfContext(full, NOW))
    expect(a.generatedAt).toBe(NOW)
  })
  it('T61 default now from clock', () => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    expect(buildSelfContext(base).generatedAt).toBe(NOW)
  })
  it('T62 missing arrays tolerated', () => {
    const bad = { ...base, goals: undefined, timers: undefined, log: undefined, medications: undefined } as unknown as SelfInput
    const c = buildSelfContext(bad, NOW)
    expect(c.was.entries).toEqual([])
    expect(c.next.goals).toEqual([])
    expect(c.doing.activeTimers).toEqual([])
    expect(renderMonologue(c)).not.toMatch(BAD)
  })
})
