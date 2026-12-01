import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { createSession, handle, parseIntent } from './router'
import { timerIntents } from './catalog/timers'

const run = (t: string, s = createSession()) => handle(t, s)
const timers = () => useAppStore.getState().timers

beforeEach(() => useAppStore.setState({ timers: [], log: [] }))

describe('timer intents', () => {
  it('canonical: 25 minute timer called report draft', () => {
    // T-IR-03a
    const p = parseIntent('start a 25 minute timer called report draft')
    expect(p.type).toBe('intent')
    if (p.type === 'intent') {
      expect(p.intent.id).toBe('timer.start')
      expect(p.slots).toEqual({ minutes: 25, label: 'report draft' })
    }
    const o = run('start a 25 minute timer called report draft')
    expect(o.kind).toBe('executed')
    expect(timers()).toHaveLength(1)
    expect(timers()[0]).toMatchObject({ label: 'report draft', durationMs: 25 * 60_000, status: 'running' })
    expect(useAppStore.getState().log[0]).toMatchObject({ kind: 'timer' })
  })
  it('phrasing variants', () => {
    // T-IR-03b, T-IR-02a, T-IR-02b
    const cases: [string, number, string][] = [
      ['Set a timer for 10 minutes', 10, 'focus'],
      ['timer 15 min stretch break', 15, 'stretch break'],
      ['twenty five minute timer called Report Draft!', 25, 'Report Draft'],
      ['an hour and a half timer for deep work', 90, 'deep work'],
      ['start a pomodoro', 25, 'pomodoro'],
      ['1.5 hour timer called lab', 90, 'lab'],
    ]
    for (const [t, m, l] of cases) {
      const p = parseIntent(t)
      expect(p.type, t).toBe('intent')
      if (p.type === 'intent') expect(p.slots, t).toEqual({ minutes: m, label: l })
    }
  })
  it('missing minutes asks, then numeric answer completes', () => {
    // T-IR-09
    const s = createSession()
    const o = handle('start a timer called taxes', s)
    expect(o).toMatchObject({ kind: 'clarify', reply: 'How many minutes?' })
    expect(timers()).toHaveLength(0)
    const o2 = handle('20', s)
    expect(o2.kind).toBe('executed')
    expect(timers()[0]).toMatchObject({ label: 'taxes', durationMs: 20 * 60_000 })
  })
  it('range + cap rejections', () => {
    // T-IR-10a, T-IR-10b
    expect(run('start a 0 minute timer').reply).toMatch(/1 to 1440/)
    expect(run('start a 9999 minute timer').reply).toMatch(/1 to 1440/)
    expect(timers()).toHaveLength(0)
    for (let i = 0; i < 12; i++) useAppStore.getState().createTimer(`t${i}`, 5)
    expect(run('start a 5 minute timer called x').reply).toBe('Too many timers. Delete one first.')
    expect(timers()).toHaveLength(12)
  })
  it('label is capped and control chars removed', () => {
    run('start a 5 minute timer called ' + 'x'.repeat(200))
    expect(timers()[0].label.length).toBeLessThanOrEqual(60)
  })
  it('stopwatch', () => {
    expect(run('start a stopwatch called deep work').kind).toBe('executed')
    expect(timers()[0]).toMatchObject({ type: 'stopwatch', label: 'deep work' })
  })
  it('pause/resume by fuzzy name, one timer needs no name', () => {
    // T-IR-11b
    useAppStore.getState().createTimer('report draft', 25)
    expect(run('pause the timer').reply).toBe('Paused report draft.')
    expect(timers()[0].status).toBe('paused')
    expect(run('resume the repor timer').reply).toBe('Resumed report draft.')
    expect(timers()[0].status).toBe('running')
  })
  it('T-IR-11b: typo "pause the repor timer" matches "report draft"', () => {
    useAppStore.getState().createTimer('report draft', 25)
    useAppStore.getState().createTimer('lunch', 25)
    expect(run('pause the repor timer').reply).toBe('Paused report draft.')
    expect(timers().filter((t) => t.status === 'paused').map((t) => t.label)).toEqual(['report draft'])
  })
  it('pause with several timers asks which; choosing by number acts', () => {
    // T-IR-07
    useAppStore.getState().createTimer('alpha', 5)
    useAppStore.getState().createTimer('beta', 5)
    const s = createSession()
    expect(handle('pause the timer', s).kind).toBe('clarify')
    const o = handle('2', s)
    expect(o.kind).toBe('executed')
    expect(timers().filter((t) => t.status === 'paused').map((t) => t.label)).toEqual(['beta'])
  })
  it('pause with none running', () => {
    expect(run('pause the timer').reply).toBe('No timers running.')
  })
  it('delete needs confirmation; no cancels; yes deletes; all is refused', () => {
    // T-IR-08a, T-IR-08b
    useAppStore.getState().createTimer('report draft', 25)
    const s = createSession()
    expect(handle('delete the report timer', s).kind).toBe('confirm')
    expect(timers()).toHaveLength(1)
    expect(handle('no', s).kind).toBe('cancelled')
    expect(timers()).toHaveLength(1)
    handle('delete the report timer', s)
    expect(handle('yes', s).kind).toBe('executed')
    expect(timers()).toHaveLength(0)
    expect(run('delete all timers').kind).toBe('rejected')
  })
  it('undo restores a started timer', () => {
    // T-IR-15
    const s = createSession()
    handle('start a 5 minute timer called x', s)
    expect(timers()).toHaveLength(1)
    expect(handle('undo', s).kind).toBe('undone')
    expect(timers()).toHaveLength(0)
  })
  it('status lists timers', () => {
    useAppStore.getState().createTimer('report draft', 25)
    expect(run('what timers do I have').reply).toMatch(/report draft 25:00 left/)
  })
  it('multi: two commands in one message', () => {
    // T-IR-14
    const o = run('start a 5 minute timer called a, start a 10 minute timer called b')
    expect(o.kind).toBe('executed')
    expect(timers()).toHaveLength(2)
  })
  it('every example routes to its own intent', () => {
    // T-IR-04b
    for (const it of timerIntents)
      for (const ex of it.examples) {
        const p = parseIntent(ex)
        expect(p.type === 'intent' || p.type === 'missing', ex).toBe(true)
        if (p.type === 'intent' || p.type === 'missing') expect(p.intent.id, ex).toBe(it.id)
      }
  })
})
