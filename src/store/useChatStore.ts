import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { CHAT_LIMITS, type ChatMessage } from '../types/chat'

interface ChatStore {
  messages: ChatMessage[]
  append: (m: Omit<ChatMessage, 'id' | 'at'>) => ChatMessage
  clear: () => void
}

let seq = 0
const mkId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`

export const useChatStore = create<ChatStore>()(
  persist(
    (set, get) => ({
      messages: [],
      append: (m) => {
        const msg: ChatMessage = { ...m, id: mkId(), at: Date.now() }
        set({ messages: [...get().messages, msg].slice(-CHAT_LIMITS.TRANSCRIPT_CAP) })
        return msg
      },
      clear: () => set({ messages: [] }),
    }),
    { name: 'saw-chat', version: 1 },
  ),
)
