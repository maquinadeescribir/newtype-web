import {
  CHAT_LIMITS,
  isRemoteChatResponse,
  type ChatProvider,
  type ChatReply,
  type ChatRequest,
} from '../../types/chat'
import { renderMonologue } from '../self'
import { useAiSettings } from './aiSettings'
import { OLLAMA_CHAT_URL, OLLAMA_MODELS_URL } from './endpoints'
import { SYSTEM_PROMPT } from './prompt'
import { say } from './router'

export class OllamaError extends Error {}

/** The shared secret that authorizes Ollama calls through the proxy. Never the computer's address. */
export function ollamaSecret(): string {
  return useAiSettings.getState().ollamaSecret?.trim() || ''
}

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  const secret = ollamaSecret()
  if (secret) headers.authorization = `Bearer ${secret}`
  return headers
}

/** Same data minimization as remote: awareness is injected here; log/food/weight/body/trust never leave. */
export function buildOllamaPayload(req: ChatRequest, model: string) {
  const ctx = { ...req.selfContext, was: { ...req.selfContext.was, entries: [] } }
  return {
    model,
    system: `${SYSTEM_PROMPT}\n${renderMonologue(ctx)}`,
    messages: [
      ...req.history.slice(-10).map((m) => ({ role: m.role, content: m.text })),
      { role: 'user', content: req.text.slice(0, CHAT_LIMITS.INPUT_CAP) },
    ],
  }
}

export async function listOllamaModels(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const res = await fetchImpl(OLLAMA_MODELS_URL, { headers: authHeaders() })
  if (!res.ok) throw new OllamaError(`http-${res.status}`)
  const data = (await res.json()) as { models?: string[] }
  return (data.models ?? []).filter(Boolean)
}

export interface OllamaDeps {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  getModel?: () => string
}

export class OllamaProvider implements ChatProvider {
  readonly id = 'ollama' as const
  constructor(private deps: OllamaDeps = {}) {}

  async available() {
    const { optIn } = useAiSettings.getState()
    return optIn
  }

  async chat(req: ChatRequest, signal?: AbortSignal): Promise<ChatReply> {
    const model = (this.deps.getModel ?? (() => useAiSettings.getState().ollamaModel))()
    if (!model) throw new OllamaError('no-model')
    if (!ollamaSecret()) throw new OllamaError('no-secret')
    const f = this.deps.fetchImpl ?? fetch
    const ctl = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      ctl.abort()
    }, this.deps.timeoutMs ?? CHAT_LIMITS.TIMEOUT_MS)
    const onAbort = () => ctl.abort()
    if (signal?.aborted) ctl.abort()
    else signal?.addEventListener('abort', onAbort)
    try {
      const res = await f(OLLAMA_CHAT_URL, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(buildOllamaPayload(req, model)),
        signal: ctl.signal,
      })
      if (!res.ok) throw new OllamaError(`http-${res.status}`)
      const data: unknown = await res.json()
      if (!isRemoteChatResponse(data)) throw new OllamaError('bad-shape')
      const text = say(data.text)
      if (!text.trim()) throw new OllamaError('empty')
      return { text, source: 'ollama', unverified: true }
    } catch (e) {
      if (signal?.aborted && !timedOut) throw e
      if (e instanceof OllamaError) throw e
      throw new OllamaError(timedOut ? 'timeout' : 'network')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}
