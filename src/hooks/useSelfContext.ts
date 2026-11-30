import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../store/useAppStore'
import { buildSelfContext, type SelfContext } from '../services/self'

/**
 * Live Self context (who/where/doing/was/next) derived from the store.
 * Selects only context-relevant slices with a shallow comparator, and tracks timers by their
 * running labels so per-second timer ticks don't re-render consumers.
 */
export function useSelfContext(): SelfContext {
  const slice = useAppStore(
    useShallow((s) => ({
      log: s.log,
      characterState: s.characterState,
      lastActivity: s.lastActivity,
      lastActivityAt: s.lastActivityAt,
      dayPart: s.dayPart,
      goals: s.goals,
      medications: s.medications,
      leaveTime: s.leaveTime,
    })),
  )
  const runningKey = useAppStore((s) =>
    s.timers
      .filter((t) => t.status === 'running')
      .map((t) => t.label)
      .join('\u0001'),
  )

  return useMemo(
    () => buildSelfContext({ ...slice, timers: useAppStore.getState().timers }),
    // runningKey stands in for `timers`: only running-label changes matter to the context.
    [slice, runningKey],
  )
}
