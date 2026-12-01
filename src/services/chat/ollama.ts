import { CHAT_LIMITS, type ChatProvider, type ChatReply, type ChatRequest } from '../../types/chat'
import { renderMonologue } from '../self'
import { useAiSettings } from './aiSettings'
import { SYSTEM_PROMPT } from './prompt'
import { say } from './router'

/** Default Ollama endpoint. Overridable in-app: the app may run on a phone while Ollama runs on the user's computer. */
export const OLLAMA_BASE = 'http://localhost:11434'

/** The user-configured Ollama address, falling back to the localhost default. */
export function ollamaBase(): string {
  const b = useAiSettings.getState().ollamaBase?.trim()
  return b || OLLAMA_BASE
}

export class OllamaError extends Error {}

export interface OllamaChatResponse {
  message?: { role?: string; content?: string }
  error?: string
}

export function isOllamaChatResponse(v: unknown): v is OllamaChatResponse {
  if (typeof v !== 'object' || v === null) return false
  const o = v as OllamaChatResponse
  return typeof o.error === 'string' || typeof o.message?.content === 'string'
}

/** Same data minimization as remote: awareness is injected here; log/food/weight/body/trust never leave. */
export function buildOllamaPayload(req: ChatRequest, model: string) {
  const ctx = { ...req.selfContext, was: { ...req.selfContext.was, entries: [] } }
  return {
    model,
    stream: false,
    system: `${SYSTEM_PROMPT}\n${renderMonologue(ctx)}`,
    messages: [
      ...req.history.slice(-10).map((m) => ({ role: m.role, content: m.text })),
      { role: 'user', content: req.text.slice(0, CHAT_LIMITS.INPUT_CAP) },
    ],
  }
}

export async function listOllamaModels(fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const res = await fetchImpl(`${ollamaBase()}/api/tags`)
  if (!res.ok) throw new OllamaError(`http-${res.status}`)
  const data = (await res.json()) as { models?: { name?: string }[] }
  return (data.models ?? []).map((m) => m.name ?? '').filter(Boolean)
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
      const res = await f(`${ollamaBase()}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(buildOllamaPayload(req, model)),
        signal: ctl.signal,
      })
      if (!res.ok) throw new OllamaError(`http-${res.status}`)
      const data: unknown = await res.json()
      if (!isOllamaChatResponse(data)) throw new OllamaError('bad-shape')
      if (typeof data.error === 'string') throw new OllamaError('model-error')
      const text = say(data.message?.content ?? '')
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
