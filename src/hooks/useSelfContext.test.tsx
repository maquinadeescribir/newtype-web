import { useEffect } from 'react'
import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { useAppStore } from '../store/useAppStore'
import { useSelfContext } from './useSelfContext'
import { SELF_LOG_WINDOW } from '../services/self'

beforeEach(() => {
  localStorage.clear()
  useAppStore.setState({
    log: [],
    lastActivity: '',
    lastActivityAt: null,
    dayPart: 'morning',
    characterState: 'idle',
    timers: [],
  })
})

describe('useSelfContext', () => {
  it('T70 default', () => {
    const { result } = renderHook(() => useSelfContext())
    expect(result.current.who.persona).toBe('Saw')
    expect(result.current.was.entries).toEqual([])
  })

  it('T71 reflects logEvent', () => {
    const { result } = renderHook(() => useSelfContext())
    act(() => useAppStore.getState().logEvent('timer', 'Timer started: x · 5m'))
    expect(result.current.was.entries[0].text).toBe('Timer started: x · 5m')
  })

  it('T72 reflects activity, dayPart, state', () => {
    const { result } = renderHook(() => useSelfContext())
    act(() => {
      const s = useAppStore.getState()
      s.setLastActivity('writing')
      s.setDayPart('work')
      s.setCharacterState('working')
    })
    expect(result.current.doing.activity).toBe('writing')
    expect(result.current.where.dayPart).toBe('work')
    expect(result.current.doing.state).toBe('working')
  })

  it('T73 no re-render on unrelated state', () => {
    let renders = 0
    renderHook(() => {
      useSelfContext()
      useEffect(() => {
        renders++
      })
    })
    const before = renders
    act(() => useAppStore.getState().setUnits('metric'))
    act(() => useAppStore.setState({ scrollTimeMs: 12345 }))
    expect(renders).toBe(before)
  })

  it('T74 log cap 300, window respected, newest first', () => {
    const { result } = renderHook(() => useSelfContext())
    act(() => {
      for (let i = 1; i <= 305; i++) useAppStore.getState().logEvent('app', 'event ' + i)
    })
    expect(useAppStore.getState().log.length).toBe(300)
    expect(result.current.was.entries).toHaveLength(SELF_LOG_WINDOW)
    expect(result.current.was.entries[0].text).toBe('event 305')
  })
})
