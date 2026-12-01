import { CHAT_LIMITS, isRemoteChatResponse, type ChatProvider, type ChatReply, type ChatRequest, type RemoteChatRequest } from '../../types/chat'
import { renderMonologue } from '../self'
import { useAiSettings } from './aiSettings'
import { LocalProvider } from './local'
import { OllamaProvider } from './ollama'
import { SYSTEM_PROMPT } from './prompt'
import { say } from './router'

export const WORKER_BASE = 'https://saw-proxy.neurospicyass.workers.dev'
export const CHAT_URL = `${WORKER_BASE}/api/llm/chat`
export const KEY_URL = `${WORKER_BASE}/api/llm/key`

export { SYSTEM_PROMPT }

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false

export class RemoteError extends Error {}

/** Data minimization: no full log, food, weight or body-scan data leaves the device. */
export function buildRemotePayload(req: ChatRequest): RemoteChatRequest {
  const ctx = { ...req.selfContext, was: { ...req.selfContext.was, entries: [] } }
  return {
    system: `${SYSTEM_PROMPT}\n${renderMonologue(ctx)}`,
    text: req.text.slice(0, CHAT_LIMITS.INPUT_CAP),
    history: req.history.slice(-10),
    context: { dayPart: req.selfContext.where.dayPart, runningTimers: req.selfContext.doing.activeTimers.length },
  }
}

export interface RemoteDeps {
  fetchImpl?: typeof fetch
  getToken?: () => string | null
  timeoutMs?: number
}

export class RemoteProvider implements ChatProvider {
  readonly id = 'remote' as const
  async available() {
    const { token, optIn } = useAiSettings.getState()
    return !!token && optIn && online()
  }
  constructor(private deps: RemoteDeps = {}) {}

  async chat(req: ChatRequest, signal?: AbortSignal): Promise<ChatReply> {
    const token = (this.deps.getToken ?? (() => useAiSettings.getState().token))()
    if (!token) throw new RemoteError('no-token')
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
      const res = await f(CHAT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(buildRemotePayload(req)),
        signal: ctl.signal,
      })
      if (!res.ok) throw new RemoteError(`http-${res.status}`)
      const data: unknown = await res.json()
      if (!isRemoteChatResponse(data)) throw new RemoteError('bad-shape')
      const text = say(data.text)
      if (!text.trim()) throw new RemoteError('empty')
      return { text, source: 'remote', unverified: true }
    } catch (e) {
      if (signal?.aborted && !timedOut) throw e
      if (e instanceof RemoteError) throw e
      throw new RemoteError(timedOut ? 'timeout' : 'network')
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }
}

export function selectProvider(deps: RemoteDeps = {}): ChatProvider {
  const { token, optIn, backend } = useAiSettings.getState()
  if (!optIn) return new LocalProvider()
  if (backend === 'ollama') return new OllamaProvider()
  if (token && online()) return new RemoteProvider(deps)
  return new LocalProvider()
}
