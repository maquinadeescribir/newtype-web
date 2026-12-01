import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CharacterTile from './tiles/CharacterTile'

vi.mock('../services/chat/orchestrator', () => ({
  sendMessage: vi.fn(async () => {
    throw new Error('boom')
  }),
}))

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CharacterChat robustness', () => {
  it('busy resets even when sendMessage throws', async () => {
    render(<CharacterTile />)
    fireEvent.click(screen.getByText('Tap to talk'))
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'hello' } })
    const send = screen.getByRole('button', { name: "Say" }) as HTMLButtonElement
    fireEvent.click(send)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000)
    })
    expect(send.disabled).toBe(false)
  })
})
