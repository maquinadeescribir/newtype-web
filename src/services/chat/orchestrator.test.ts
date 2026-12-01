import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { useChatStore } from '../../store/useChatStore'
import { useTrustGraphStore } from '../../store/useTrustGraphStore'
import type { ChatProvider, ChatReply, ChatRequest } from '../../types/chat'
import { renderMonologue } from '../self'
import { LocalProvider } from './local'
import { sendMessage } from './orchestrator'

function stub(reply: Partial<ChatReply> = {}) {
  const calls: ChatRequest[] = []
  const p: ChatProvider = {
    id: 'remote',
    available: async () => true,
    chat: async (req) => {
      calls.push(req)
      return { text: 'stub reply', source: 'remote', unverified: true, ...reply }
    },
  }
  return { p, calls }
}

function seedTrust(credential: 'meta-analysis' | 'social-post' = 'meta-analysis') {
  const t = useTrustGraphStore.getState()
  t.addPerson({ id: 'dra', name: 'Dr A' })
  t.setDomainRecord('dra', 'health', { competence: 0.9, care: 0.8, alignment: 0.6, uncertainty: 0.1 })
  t.addClaim({ id: 'c1', text: 'Consistent sleep timing improves daytime focus.', domains: ['health'], sourceId: 'dra', credential })
}

beforeEach(() => {
  useChatStore.getState().clear()
  useAppStore.setState({ timers: [], log: [] } as never)
  useTrustGraphStore.setState({ people: {}, edges: {}, claims: {} } as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('orchestrator', () => {
  it('T-AG-01 self-context rebuilt each turn; new timer shows in second preamble', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T10:00:00'))
    const { p, calls } = stub()
    await sendMessage('tell me something odd about owls', { provider: p })
    vi.setSystemTime(new Date('2026-01-01T10:00:05'))
    await sendMessage('start a 25 minute timer called report draft')
    await sendMessage('tell me something odd about owls again', { provider: p })
    expect(calls).toHaveLength(2)
    expect(calls[1].selfContext.generatedAt).not.toBe(calls[0].selfContext.generatedAt)
    expect(calls[1].preamble.toLowerCase()).toContain('report draft')
    expect(calls[0].preamble.toLowerCase()).not.toContain('report draft')
  })

  it('T-AG-02 provider always gets selfContext + matching preamble', async () => {
    const { p, calls } = stub()
    await sendMessage('tell me something odd about owls', { provider: p })
    expect(calls[0].selfContext).toBeTruthy()
    expect(calls[0].preamble).toBe(renderMonologue(calls[0].selfContext))
  })

  it('T-AG-03 confident intent never reaches provider; open question does, once', async () => {
    const { p, calls } = stub()
    const r = await sendMessage('start a 25 minute timer called report draft', { provider: p })
    expect(calls).toHaveLength(0)
    expect(r.source).toBe('router')
    await sendMessage('tell me something odd about owls', { provider: p })
    expect(calls).toHaveLength(1)
  })

  it('T-AG-04a answers with the top-ranked claim', async () => {
    seedTrust()
    useTrustGraphStore.getState().addPerson({ id: 'rando', name: 'Random' })
    useTrustGraphStore.getState().setDomainRecord('rando', 'health', { competence: 0.2, care: 0.8, uncertainty: 0.6 })
    useTrustGraphStore.getState().addClaim({ id: 'c2', text: 'Sleep does not matter at all.', domains: ['health'], sourceId: 'rando', credential: 'social-post' })
    const { p, calls } = stub()
    const r = await sendMessage('what helps with sleep?', { provider: p })
    expect(r.text).toContain('Consistent sleep timing')
    expect(calls).toHaveLength(0)
  })

  it('T-AG-04b nearby domain found; unrelated gives none', async () => {
    seedTrust()
    const near = await new LocalProvider().chat({ text: 'what does nutrition research say?', selfContext: undefined as never, preamble: '', history: [] })
    expect(near.text).toContain('Strongest source')
    const far = await new LocalProvider().chat({ text: 'what is a good way to learn chess?', selfContext: undefined as never, preamble: '', history: [] })
    expect(far.text).not.toContain('Consistent sleep')
  })

  it('T-AG-05 names basis in human wording with confidence', async () => {
    seedTrust()
    const r = await sendMessage('what helps with sleep?')
    expect(r.text).toMatch(/Strongest source: meta-analysis, (high|moderate|low) confidence/)
    expect(r.basis).toContain('meta-analysis')
  })

  it('T-AG-06 overlay stated neutrally', async () => {
    seedTrust()
    const r = await sendMessage('what helps with sleep?')
    expect(r.text).not.toMatch(/should|wrong|bad|ignore|dangerous/i)
  })

  it('T-AG-07a no claim -> no trusted source; care-gated -> not presented', async () => {
    const r = await sendMessage('what helps with sleep?')
    expect(r.text).toBe("I don't have a trusted source on that.")
    useTrustGraphStore.getState().addPerson({ id: 'ghost', name: 'Ghost' })
    useTrustGraphStore.getState().addClaim({ id: 'g1', text: 'Secret claim text.', domains: ['health'], sourceId: 'ghost', credential: 'anecdote' })
    const r2 = await sendMessage('what helps with sleep?')
    expect(r2.text).not.toContain('Secret claim text')
  })

  it('T-AG-07b remote reply is labeled unverified', async () => {
    const { p } = stub()
    const r = await sendMessage('tell me something odd about owls', { provider: p })
    expect(r.source).toBe('remote')
    expect(r.unverified).toBe(true)
  })

  it('T-AG-08 direct voice across many local replies', async () => {
    const inputs = [
      'hello', 'thanks', 'I am tired', 'I am anxious', 'help', 'what can you do', 'good morning', 'how are you', 'i feel bad',
      'i failed', 'i am stuck', 'i cant focus', 'what now', 'i want to quit', 'good night', 'tell me a joke', 'i did it', 'done',
      'log water', 'log coffee', 'start a 5 minute timer', 'status', 'undo', 'what helps with sleep?', 'ok', 'yes', 'no', 'bye',
      'i am overwhelmed', 'motivate me', 'am i doing ok', 'i procrastinated', 'what should i do', 'i hate this', 'lol', '???',
      'i missed my routine', 'show me goals', 'open water', 'who are you',
    ]
    for (const t of inputs) {
      const r = await sendMessage(t, { provider: new LocalProvider() })
      expect(r.text.length, t).toBeGreaterThan(0)
      expect(r.text.length, t).toBeLessThanOrEqual(280)
      expect(r.text, t).not.toMatch(/you'?ve got this|great job|proud of you/i)
      expect(r.text, t).not.toMatch(/\bmeds?\b|medication/i)
    }
  })

  it('T-AG-09 canonical timer logs character + timer entries; self-context shows it', async () => {
    await sendMessage('start a 25 minute timer called report draft')
    const kinds = useAppStore.getState().log.map((e) => e.kind)
    expect(kinds).toContain('character')
    expect(kinds).toContain('timer')
    const { p, calls } = stub()
    await sendMessage('tell me something odd about owls', { provider: p })
    expect(calls[0].preamble.toLowerCase()).toContain('report draft')
  })

  it('T-AG-10 no location unless supplied', async () => {
    const { p, calls } = stub()
    await sendMessage('tell me something odd about owls', { provider: p })
    expect(calls[0].selfContext.where.location).toBeNull()
  })

  it('failure of provider falls back locally with notice, not blank', async () => {
    const bad: ChatProvider = { id: 'remote', available: async () => true, chat: async () => { throw new Error('x') } }
    const r = await sendMessage('tell me something odd about owls', { provider: bad })
    expect(r.text.length).toBeGreaterThan(0)
    expect(r.notice).toBe('Offline brain — using local.')
  })
})
