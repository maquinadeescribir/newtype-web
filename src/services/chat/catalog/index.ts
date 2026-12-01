import type { Intent } from '../types'
import { coreIntents } from './core'
import { timerIntents } from './timers'
import { trackerIntents } from './trackers'

export const INTENTS: Intent[] = [...coreIntents, ...timerIntents, ...trackerIntents]
