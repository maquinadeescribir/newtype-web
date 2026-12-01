import { buildResponse } from '../dialogue'
import { useAppStore } from '../../store/useAppStore'
import type { ChatProvider, ChatReply, ChatRequest } from '../../types/chat'
import { fallbackText, say } from './router'
import { NO_SOURCE, looksFactual, trustedAnswer, topicDomain } from './trustAnswer'

/** Offline provider: trust graph + canned dialogue. Makes zero network calls. */
export class LocalProvider implements ChatProvider {
  readonly id = 'local' as const
  async available() {
    return true
  }
  async chat(req: ChatRequest): Promise<ChatReply> {
    const t = trustedAnswer(req.text)
    if (t) return { text: t.text, source: 'local', basis: t.basis }
    if (looksFactual(req.text) && topicDomain(req.text)) return { text: NO_SOURCE, source: 'local' }
    const s = useAppStore.getState()
    const r = buildResponse(req.text, {
      timers: s.timers,
      medications: s.medications,
      goals: s.goals,
      scrollTimeMs: s.scrollTimeMs,
      lastActivity: s.lastActivity,
      self: req.selfContext,
    })
    // dialogue's timer branch must never claim an action the router did not execute.
    if (r.action) return { text: fallbackText(), source: 'local' }
    return { text: say(r.text), source: 'local' }
  }
}
