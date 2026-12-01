import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** Holds only an opaque proxy token. The provider key itself is never stored client-side. */
interface AiSettings {
  token: string | null
  optIn: boolean
  setToken: (t: string | null) => void
  setOptIn: (v: boolean) => void
}

export const useAiSettings = create<AiSettings>()(
  persist(
    (set) => ({
      token: null,
      optIn: false,
      setToken: (token) => set({ token, ...(token ? {} : { optIn: false }) }),
      setOptIn: (optIn) => set({ optIn }),
    }),
    { name: 'saw-ai', version: 1 },
  ),
)
