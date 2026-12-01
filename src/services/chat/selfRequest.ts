import { useAppStore } from '../../store/useAppStore'
import { useChatStore } from '../../store/useChatStore'
import type { ChatRequest } from '../../types/chat'
import { buildSelfContext, renderMonologue, type SelfContext } from '../self'

export function currentSelfContext(now: number = Date.now()): SelfContext {
  const s = useAppStore.getState()
  return buildSelfContext(
    {
      log: s.log,
      characterState: s.characterState,
      lastActivity: s.lastActivity,
      lastActivityAt: s.lastActivityAt,
      dayPart: s.dayPart,
      goals: s.goals,
      medications: s.medications,
      leaveTime: s.leaveTime,
      timers: s.timers,
    },
    now,
  )
}

export function buildRequest(text: string): ChatRequest {
  const selfContext = currentSelfContext()
  const history = useChatStore
    .getState()
    .messages.slice(-10)
    .map((m) => ({ role: m.role, text: m.text }))
  return { text, selfContext, preamble: renderMonologue(selfContext), history }
}
