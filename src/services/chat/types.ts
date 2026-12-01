import type { TileType } from '../../types'
import type { useAppStore } from '../../store/useAppStore'
import type { Norm } from './normalize'

export type Slots = Record<string, string | number | undefined>
export type AppState = ReturnType<typeof useAppStore.getState>
export type SnapKey = keyof AppState

export interface ChoiceOption {
  label: string
  intentId: string
  slots: Slots
}

export interface Match {
  score: number
  slots: Slots
  missing?: { slot: string; prompt: string }
  ask?: { prompt: string; options: ChoiceOption[] }
}

export type Check =
  | { ok: true; slots: Slots; confirm?: string }
  | { ok: false; reply: string; clarify?: { prompt: string; options: ChoiceOption[] } }

export interface Intent {
  id: string
  /** Tiles this intent serves (used by the coverage meta test). */
  tiles: TileType[]
  /** >=3 phrasings that must route here (fixture + user help). */
  examples: string[]
  match(n: Norm): Match | null
  check?(slots: Slots): Check
  run(slots: Slots): string
  touches?: SnapKey[]
  destructive?: boolean
  /** Free-text intents: "ate mac and cheese" must not be split on "and". */
  noSplit?: boolean
}

export type Parse =
  | { type: 'intent'; intent: Intent; slots: Slots; score: number }
  | { type: 'missing'; intent: Intent; slots: Slots; slot: string; prompt: string }
  | { type: 'ambiguous'; prompt: string; options: ChoiceOption[] }
  | { type: 'none' }

export type Outcome =
  | { kind: 'executed'; reply: string; intentId: string; undoable: boolean }
  | { kind: 'confirm' | 'clarify' | 'cancelled' | 'rejected' | 'undone'; reply: string; intentId?: string }
  | { kind: 'none'; reply: string }
