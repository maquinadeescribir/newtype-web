import { describe, it, expect } from 'vitest'
import { buildResponse, type DialogueContext } from './dialogue'
import { buildSelfContext } from './self'

const ctx: DialogueContext = {
  timers: [],
  medications: [],
  goals: [],
  scrollTimeMs: 0,
  lastActivity: 'writing',
}
const self = buildSelfContext(
  {
    log: [],
    characterState: 'idle',
    lastActivity: 'writing',
    lastActivityAt: null,
    dayPart: 'work',
    goals: [],
    timers: [],
    medications: [],
  },
  1_700_000_000_000,
)
const INPUTS = ['start a 25 minute timer called report', 'what timers are running', 'hello there', 'xyzzy', '']

describe('buildResponse self wiring', () => {
  it('T75 output unchanged when self is supplied (apart from monologue)', () => {
    for (const i of INPUTS) {
      const { monologue, ...rest } = buildResponse(i, { ...ctx, self })
      expect(monologue).toBeTypeOf('string')
      expect(rest).toEqual(buildResponse(i, ctx))
    }
  })
  it('T76 no monologue key without self', () => {
    for (const i of INPUTS) expect('monologue' in buildResponse(i, ctx)).toBe(false)
  })
  it('T77 monologue is first-person plain text', () => {
    const m = buildResponse('hello', { ...ctx, self }).monologue ?? ''
    expect(m).toMatch(/^I am Saw/)
    expect(m).not.toMatch(/undefined|null|NaN/)
  })
})
