import type { SelfContext } from '../services/self'

export type ChatRole = 'user' | 'assistant'
export type ReplySource = 'router' | 'local' | 'remote' | 'ollama'

export const CHAT_LIMITS = {
  CONFIDENCE: 0.6,
  MARGIN: 0.1,
  TIMEOUT_MS: 15_000,
  TRANSCRIPT_CAP: 100,
  INPUT_CAP: 500,
  MAX_MULTI: 3,
  REPLY_CAP: 280,
} as const

export interface ChatMessage {
  id: string
  role: ChatRole
  text: string
  at: number
  source?: ReplySource
  intentId?: string
  unverified?: boolean
  notice?: string
  undoable?: boolean
}

export interface ChatReply {
  text: string
  source: ReplySource
  intentId?: string
  unverified?: boolean
  notice?: string
  basis?: string
  undoable?: boolean
  cancelled?: boolean
}

export interface ChatRequest {
  text: string
  selfContext: SelfContext
  preamble: string
  history: { role: ChatRole; text: string }[]
}

export interface ChatProvider {
  id: 'local' | 'remote' | 'ollama'
  available(): Promise<boolean>
  chat(req: ChatRequest, signal?: AbortSignal): Promise<ChatReply>
}

/** Wire contract with the proxy. Shared so client and tests agree on one shape. */
export interface RemoteChatRequest {
  system: string
  text: string
  history: { role: ChatRole; text: string }[]
  context: { dayPart: string; runningTimers: number }
}
export interface RemoteChatResponse {
  text: string
}
export function isRemoteChatResponse(v: unknown): v is RemoteChatResponse {
  return typeof v === 'object' && v !== null && typeof (v as { text?: unknown }).text === 'string'
}
