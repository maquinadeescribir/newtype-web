import { useAppStore } from '../../store/useAppStore'
import { useChatStore } from '../../store/useChatStore'
import { CHAT_LIMITS, type ChatProvider, type ChatReply } from '../../types/chat'
import { LocalProvider } from './local'
import { selectProvider } from './remote'
import { createSession, handle, type Session } from './router'
import { buildRequest } from './selfRequest'
import { trustedAnswer } from './trustAnswer'

const session: Session = createSession()
export const chatSession = session

export interface SendOptions {
  provider?: ChatProvider
  signal?: AbortSignal
  session?: Session
}

function record(userText: string, reply: ChatReply): void {
  const chat = useChatStore.getState()
  chat.append({ role: 'user', text: userText })
  chat.append({
    role: 'assistant',
    text: reply.text,
    source: reply.source,
    intentId: reply.intentId,
    unverified: reply.unverified,
    notice: reply.notice,
    undoable: reply.undoable,
  })
  useAppStore.getState().logEvent('character', `Chat: ${userText.slice(0, 60)}`)
}

/** Router first (local, no network) -> trust graph -> provider. Never throws. */
export async function sendMessage(raw: string, opts: SendOptions = {}): Promise<ChatReply> {
  const text = raw.trim().slice(0, CHAT_LIMITS.INPUT_CAP)
  if (!text) return { text: '', source: 'router' }

  const out = handle(text, opts.session ?? session)
  if (out.kind !== 'none') {
    const reply: ChatReply = {
      text: out.reply,
      source: 'router',
      intentId: 'intentId' in out ? out.intentId : undefined,
      undoable: out.kind === 'executed' ? out.undoable : undefined,
    }
    record(text, reply)
    return reply
  }

  const req = buildRequest(text)
  const trusted = trustedAnswer(text)
  if (trusted) {
    const reply: ChatReply = { text: trusted.text, source: 'local', basis: trusted.basis }
    record(text, reply)
    return reply
  }

  const provider = opts.provider ?? selectProvider()
  let reply: ChatReply
  try {
    reply = await provider.chat(req, opts.signal)
  } catch {
    if (opts.signal?.aborted) {
      reply = { text: 'Cancelled.', source: 'local', cancelled: true }
      record(text, reply)
      return reply
    }
    reply = await new LocalProvider().chat(req)
    reply = { ...reply, notice: 'Offline brain — using local.' }
  }
  record(text, reply)
  return reply
}
