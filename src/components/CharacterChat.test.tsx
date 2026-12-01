import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CharacterTile from './tiles/CharacterTile'
import TimerStackTile from './tiles/TimerStackTile'
import { useAppStore } from '../store/useAppStore'
import { useChatStore } from '../store/useChatStore'
import { useAiSettings } from '../services/chat/aiSettings'
import { sendMessage } from '../services/chat/orchestrator'

// jsdom has no layout: emulate a scrollable element so scrollTop assignments are observable.
const realFetch = globalThis.fetch
const scrollTops = new WeakMap<object, number>()
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 4321 })
  Object.defineProperty(HTMLElement.prototype, 'scrollTop', {
    configurable: true,
    get() {
      return scrollTops.get(this) ?? 0
    },
    set(v: number) {
      scrollTops.set(this, v)
    },
  })
  vi.useFakeTimers()
  localStorage.clear()
  useChatStore.setState({ messages: [] })
  useAiSettings.setState({ token: null, optIn: false })
  useAppStore.setState({ timers: [], characterSpeech: null, characterState: 'idle', dayPart: 'work' } as never)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.stubGlobal('fetch', realFetch)
})

const scene = () => document.querySelector('.char-scene') as HTMLElement
const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement
const log = () => screen.getByRole('log')
const open = () => fireEvent.click(screen.getByText('Tap to talk'))
async function settle(ms = 500) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}
async function say(text: string) {
  fireEvent.change(box(), { target: { value: text } })
  fireEvent.keyDown(box(), { key: 'Enter' })
  await settle()
}

describe('CharacterChat', () => {
  it('T-UX-01 opens the composer; scene markup unchanged', () => {
    render(<CharacterTile />)
    expect(scene().dataset.daypart).toBe('work')
    expect(scene().dataset.state).toBe('idle')
    expect(scene().querySelector('.char-vignette')).toBeTruthy()
    open()
    expect(box()).toBeTruthy()
    expect(scene().dataset.daypart).toBe('work')
    expect(scene().dataset.scene).toBe('work')
  })

  it('T-UX-02a Enter sends, Shift+Enter does not, Escape closes', async () => {
    render(<CharacterTile />)
    open()
    fireEvent.change(box(), { target: { value: 'a' } })
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true })
    expect(useChatStore.getState().messages).toHaveLength(0)
    await say('what is running')
    const bubbles = within(log()).getAllByText(/./).filter((e) => e.className.includes('char-msg'))
    expect(bubbles.length).toBe(2)
    expect(bubbles[0].dataset.role).toBe('user')
    expect(bubbles[1].dataset.role).toBe('assistant')
    fireEvent.keyDown(box(), { key: 'Escape' })
    expect(screen.queryByLabelText('Message')).toBeNull()
  })

  it('T-UX-02b whitespace submit does nothing', async () => {
    render(<CharacterTile />)
    open()
    await say('   ')
    expect(useChatStore.getState().messages).toHaveLength(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('T-UX-03 scrolls to bottom, aria-live', () => {
    for (let i = 0; i < 30; i++) useChatStore.getState().append({ role: 'user', text: `m${i}` })
    render(<CharacterTile />)
    open()
    expect(log().getAttribute('aria-live')).toBe('polite')
    expect(log().scrollTop).toBe(4321)
  })

  it('T-UX-04 reply persists past 10s; legacy bubble clears', async () => {
    render(<CharacterTile />)
    open()
    await say('what is running')
    expect(document.querySelector('.char-speech')).toBeTruthy()
    const reply = useChatStore.getState().messages[1].text
    await settle(10_000)
    expect(document.querySelector('.char-speech')).toBeNull()
    expect(within(log()).getByText(reply)).toBeTruthy()
  })

  it('T-UX-05 state: listening -> thinking -> speaking -> idle', async () => {
    render(<CharacterTile />)
    const seen: string[] = []
    const mark = () => {
      const s = scene().dataset.state!
      if (seen[seen.length - 1] !== s) seen.push(s)
    }
    mark()
    open()
    mark()
    fireEvent.change(box(), { target: { value: 'what is running' } })
    fireEvent.keyDown(box(), { key: 'Enter' })
    mark()
    await settle(500)
    mark()
    await settle(10_000)
    mark()
    expect(seen).toEqual(['idle', 'listening', 'thinking', 'speaking', 'idle'])
  })

  it('T-UX-06a caps at 100 and Clear empties store + storage', async () => {
    for (let i = 0; i < 105; i++) useChatStore.getState().append({ role: 'user', text: `m${i}` })
    expect(useChatStore.getState().messages).toHaveLength(100)
    expect(useChatStore.getState().messages[0].text).toBe('m5')
    render(<CharacterTile />)
    open()
    fireEvent.click(screen.getByText('Clear conversation'))
    expect(useChatStore.getState().messages).toHaveLength(0)
    expect(JSON.parse(localStorage.getItem('saw-chat')!).state.messages).toEqual([])
  })

  it('T-UX-06b persisted transcript survives reload', async () => {
    useChatStore.getState().append({ role: 'user', text: 'remember me' })
    const raw = localStorage.getItem('saw-chat')!
    expect(raw).toContain('remember me')
    useChatStore.setState({ messages: [] })
    localStorage.setItem('saw-chat', raw)
    await act(async () => {
      await useChatStore.persist.rehydrate()
    })
    render(<CharacterTile />)
    open()
    expect(within(log()).getByText('remember me')).toBeTruthy()
  })

  it('T-UX-07 three chips on empty transcript; click submits', async () => {
    render(<CharacterTile />)
    open()
    const chips = document.querySelectorAll('.char-chip')
    expect(chips).toHaveLength(3)
    fireEvent.click(chips[1])
    await settle()
    expect(useChatStore.getState().messages[0].text).toBe(chips[1].textContent)
    expect(document.querySelectorAll('.char-chip')).toHaveLength(0)
  })

  it('T-UX-08 input blocked at 500 chars, counter shown', () => {
    render(<CharacterTile />)
    open()
    fireEvent.change(box(), { target: { value: 'x'.repeat(501) } })
    expect(box().value).toHaveLength(500)
    expect(screen.getByText('500/500')).toBeTruthy()
  })

  it('T-E2E-1 canonical sentence makes a timer, shows it, and says so', async () => {
    render(
      <>
        <CharacterTile />
        <TimerStackTile />
      </>,
    )
    open()
    await say('start a 25 minute timer called report draft')
    const timers = useAppStore.getState().timers
    expect(timers).toHaveLength(1)
    expect(timers[0].label).toBe('report draft')
    const bar = document.querySelector('.timer-bar')!
    expect(bar.textContent).toMatch(/report draft\s*25:00/)
    expect(within(log()).getByText('25 minute timer started for report draft.')).toBeTruthy()
  })
})

describe('T-NF-01 local path does zero network I/O', () => {
  it('20 mixed turns, no AI key -> no fetch', async () => {
    vi.useRealTimers()
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const turns = [
      'start a 25 minute timer called report draft',
      'what is running',
      'pause the timer',
      'resume the timer',
      'how am I doing',
      'what should I do next',
      'tell me about the weather in paris',
      'asdf qwerty zxcv',
      'who can I trust about sleep',
      'undo',
      'hello',
      'stop all timers',
      'log water',
      'what did I do earlier',
      'I feel overwhelmed',
      'delete all',
      'start a 5 minute timer',
      'what is the meaning of life',
      '???',
      'thanks',
    ]
    expect(turns).toHaveLength(20)
    for (const t of turns) await sendMessage(t)
    expect(f).not.toHaveBeenCalled()
    expect(useChatStore.getState().messages.length).toBeGreaterThanOrEqual(40)
  })
})
