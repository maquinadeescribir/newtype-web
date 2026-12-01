import type { Intent } from '../types'
import { coreIntents } from './core'
import { timerIntents } from './timers'
import { trackerIntents } from './trackers'
import { wellbeingIntents } from './wellbeing'

export const INTENTS: Intent[] = [...coreIntents, ...timerIntents, ...trackerIntents, ...wellbeingIntents]
