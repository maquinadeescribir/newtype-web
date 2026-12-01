import type { Intent } from '../types'
import { pat } from './util'

export const coreIntents: Intent[] = [
  {
    id: 'help',
    tiles: [],
    examples: ['help', 'what can you do', 'what can I say'],
    match: (n) => pat(n, /^(help|what can (you|i) (do|say)|commands)$/i, 0.95),
    run: () => 'Say things like "start a 25 minute timer called report draft", "drink water", "took my vitamin", "open the food log", "what was I doing?". Say undo to reverse the last change.',
  },
]
