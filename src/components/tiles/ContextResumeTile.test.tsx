import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import ContextResumeTile from './ContextResumeTile'
import { useAppStore } from '../../store/useAppStore'

const FALLBACK = 'No past session on record. What are we working on?'

describe('ContextResumeTile "What was I doing?"', () => {
  let speak: ReturnType<typeof vi.fn>
  beforeEach(() => {
    localStorage.clear()
    speak = vi.fn()
    useAppStore.setState({ log: [], lastActivity: '', lastActivityAt: null, speak })
  })

  it('T78 populated → speaks last activity with relative time', () => {
    useAppStore.setState({ lastActivity: 'report draft', lastActivityAt: Date.now() - 5 * 60_000 })
    render(<ContextResumeTile />)
    fireEvent.click(screen.getByRole('button', { name: /what was i doing/i }))
    expect(speak).toHaveBeenCalledTimes(1)
    expect(speak.mock.calls[0][0]).toContain('report draft')
    expect(speak.mock.calls[0][0]).toContain('5m ago')
  })

  it('T78b log only → speaks newest log entry', () => {
    useAppStore.getState().logEvent('app', 'Goal added: ship')
    render(<ContextResumeTile />)
    fireEvent.click(screen.getByRole('button', { name: /what was i doing/i }))
    expect(speak.mock.calls[0][0]).toContain('Goal added: ship')
  })

  it('T79 empty → existing fallback', () => {
    render(<ContextResumeTile />)
    fireEvent.click(screen.getByRole('button', { name: /what was i doing/i }))
    expect(speak).toHaveBeenCalledWith(FALLBACK)
  })
})
