import { beforeEach, describe, expect, it } from 'vitest'
import { useChatStore } from './useChatStore'
import { CHAT_LIMITS } from '../types/chat'

beforeEach(() => useChatStore.getState().clear())

describe('useChatStore', () => {
  it('appends with id + timestamp and keeps order', () => {
    const a = useChatStore.getState().append({ role: 'user', text: 'hi' })
    useChatStore.getState().append({ role: 'assistant', text: 'yo', source: 'router' })
    const m = useChatStore.getState().messages
    expect(m.map((x) => x.text)).toEqual(['hi', 'yo'])
    expect(a.id).toBeTruthy()
    expect(m[0].id).not.toBe(m[1].id)
  })
  it('caps transcript at 100, dropping oldest', () => {
    for (let i = 0; i < 105; i++) useChatStore.getState().append({ role: 'user', text: `m${i}` })
    const m = useChatStore.getState().messages
    expect(m).toHaveLength(CHAT_LIMITS.TRANSCRIPT_CAP)
    expect(m[0].text).toBe('m5')
    expect(m[99].text).toBe('m104')
  })
  it('clear empties the transcript', () => {
    useChatStore.getState().append({ role: 'user', text: 'x' })
    useChatStore.getState().clear()
    expect(useChatStore.getState().messages).toEqual([])
  })
  it('persists to its own key, not saw-state', () => {
    useChatStore.getState().append({ role: 'user', text: 'persist me' })
    expect(localStorage.getItem('saw-chat')).toContain('persist me')
    expect(localStorage.getItem('saw-state') ?? '').not.toContain('persist me')
  })
})
