import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type AiBackend = 'remote' | 'ollama'

/** Holds only an opaque proxy token. The provider key itself is never stored client-side. */
interface AiSettings {
  token: string | null
  optIn: boolean
  backend: AiBackend
  ollamaModel: string
  /** Opaque Bearer token that authorizes Ollama through the proxy. Never the computer's address. */
  ollamaSecret: string
  setToken: (t: string | null) => void
  setOptIn: (v: boolean) => void
  setBackend: (b: AiBackend) => void
  setOllamaModel: (m: string) => void
  setOllamaSecret: (s: string) => void
}

export const useAiSettings = create<AiSettings>()(
  persist(
    (set) => ({
      token: null,
      optIn: false,
      backend: 'remote',
      ollamaModel: '',
      ollamaSecret: '',
      setToken: (token) => set({ token, ...(token ? {} : { optIn: false }) }),
      setOptIn: (optIn) => set({ optIn }),
      setBackend: (backend) => set({ backend }),
      setOllamaModel: (ollamaModel) => set({ ollamaModel }),
      setOllamaSecret: (ollamaSecret) => set({ ollamaSecret }),
    }),
    { name: 'saw-ai', version: 1 },
  ),
)
