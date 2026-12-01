import type { Intent } from '../types'
import { coreIntents } from './core'
import { timerIntents } from './timers'

export const INTENTS: Intent[] = [...coreIntents, ...timerIntents]
