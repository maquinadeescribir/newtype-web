import { beforeEach, describe, expect, it } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { createSession, handle, parseIntent } from './router'
import { wellbeingIntents } from './catalog/wellbeing'

const S = () => useAppStore.getState()
beforeEach(() =>
  useAppStore.setState({ bodyEntries: [], goodThings: [], goodDeeds: [], stimFavs: [], fidgets: [], hyperfixation: null, envLevels: {}, scrollTimeMs: 0, activePanel: null, units: 'imperial' } as never),
)

describe('wellbeing catalog', () => {
  it('body scan with side given', () => {
    // T-IR-05
    handle('my left arm is sore', createSession())
    expect(S().bodyEntries[0]).toMatchObject({ part: 'l-arm', feeling: 'Sore' })
  })
  it('body scan asks side then logs', () => {
    // T-IR-05, T-IR-07
    const s = createSession()
    expect(handle('my arm hurts', s).kind).toBe('clarify')
    expect(S().bodyEntries).toHaveLength(0)
    handle('2', s)
    expect(S().bodyEntries[0]).toMatchObject({ part: 'r-arm' })
  })
  it('headache', () => {
    // T-IR-05
    handle('I have a headache', createSession())
    expect(S().bodyEntries[0].part).toBe('head')
  })
  it('env set / range / save', () => {
    // T-IR-05, T-IR-10
    handle('set noise to 4', createSession())
    expect(S().envLevels.sound).toBe(4)
    expect(handle('set sound to 9', createSession()).kind).toBe('rejected')
    expect(S().envLevels.sound).toBe(4)
    expect(handle('save environment reading', createSession()).kind).toBe('executed')
  })
  it('ayudame opens panel', () => {
    // T-IR-ayu
    handle("I'm overloaded", createSession())
    expect(S().activePanel).toBe('ayudame')
  })
  it('T-IR-ayu: panicking opens ayudame with panic step 1', () => {
    const o = handle("I'm panicking", createSession())
    expect(S().activePanel).toBe('ayudame')
    expect(o.reply).toContain('This is a false alarm')
  })
  it('T-IR-ayu: "shutting down" opens ayudame with shutdown step 1', () => {
    const o = handle('shutting down', createSession())
    expect(S().activePanel).toBe('ayudame')
    expect(o.reply).toContain('Permission to stop')
  })
  it('good thing / deed / toggle', () => {
    // T-IR-05
    const s = createSession()
    handle('good thing: shipped the build', s)
    expect(S().goodThings[0].text).toBe('shipped the build')
    handle('add good deed: call mom', s)
    expect(S().goodDeeds[0].done).toBe(false)
    handle('mark good deed call mom done', s)
    expect(S().goodDeeds[0].done).toBe(true)
  })
  it('stim / fidget / hyperfixation', () => {
    // T-IR-05, T-IR-08a
    const s = createSession()
    handle('add stim favorite: rocking', s)
    expect(S().stimFavs).toContain('rocking')
    handle('add fidget: cube in desk drawer', s)
    expect(S().fidgets[0]).toMatchObject({ name: 'cube', location: 'desk drawer' })
    handle("I'm hyperfixating on rust", s)
    expect(S().hyperfixation?.topic).toBe('rust')
    expect(handle('clear hyperfixation', s).kind).toBe('confirm')
    expect(S().hyperfixation).not.toBeNull()
    handle('yes', s)
    expect(S().hyperfixation).toBeNull()
  })
  it('scroll + units', () => {
    // T-IR-05
    useAppStore.setState({ scrollTimeMs: 600000 })
    expect(handle('how long have I been scrolling', createSession()).reply).toBe('Scroll time: 10 min.')
    handle('reset scroll time', createSession())
    expect(S().scrollTimeMs).toBe(0)
    handle('switch to metric', createSession())
    expect(S().units).toBe('metric')
  })
  it('examples route to their own intent', () => {
    // T-IR-04b
    for (const it of wellbeingIntents)
      for (const ex of it.examples) {
        const p = parseIntent(ex)
        expect(p.type === 'intent' || p.type === 'missing', ex).toBe(true)
        if (p.type === 'intent' || p.type === 'missing') expect(p.intent.id, ex).toBe(it.id)
      }
  })
})
