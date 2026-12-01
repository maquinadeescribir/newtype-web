import type { Domain } from '../types/trust'

/** Built-in taxonomy (tree via parent pointers). Founder may extend at QA. */
export const DEFAULT_TAXONOMY: Domain[] = [
  { id: 'math', name: 'Math', parent: null, tags: ['mathematics', 'maths', 'algebra', 'calculus', 'statistics'] },
  { id: 'history', name: 'History', parent: null, tags: ['historical'] },
  { id: 'music', name: 'Music', parent: null, tags: ['musical'] },
  { id: 'music/hip-hop', name: 'Hip-hop', parent: 'music', tags: ['hip-hop', 'hiphop', 'hip hop', 'rap'] },
  { id: 'music/jazz', name: 'Jazz', parent: 'music', tags: ['jazz'] },
  { id: 'health', name: 'Health', parent: null, tags: ['medicine', 'medical', 'nutrition', 'fitness'] },
  { id: 'politics', name: 'Politics', parent: null, tags: ['government', 'policy', 'elections'] },
  { id: 'finance', name: 'Finance', parent: null, tags: ['money', 'investing', 'economics'] },
]
