import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { useChatStore } from '../../store/useChatStore'
import { sendMessage } from '../../services/chat/orchestrator'
import { CHAT_LIMITS } from '../../types/chat'

export const SUGGESTIONS = ['start a 25 minute timer called focus', 'what is running', 'what should I do next']

const THINK_MS = 400

/** Composer + transcript for the body double. Hands/Mind/Voice live in services/chat; this is only the surface. */
export default function CharacterChat() {
  const messages = useChatStore((s) => s.messages)
  const clearChat = useChatStore((s) => s.clear)
  const setCharacterState = useAppStore((s) => s.setCharacterState)
  const speak = useAppStore((s) => s.speak)
  const anyRunning = useAppStore((s) => s.timers.some((t) => t.status === 'running'))

  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const alive = useRef(true)

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      abortRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, open])

  function openTalk() {
    setOpen(true)
    setCharacterState('listening')
  }

  function closeTalk() {
    setOpen(false)
    setInput('')
    setCharacterState(anyRunning ? 'working' : 'idle')
  }

  async function submit(raw: string) {
    const text = raw.trim()
    if (!text || busy) return
    setInput('')
    setBusy(true)
    setCharacterState('thinking')
    const ctl = new AbortController()
    abortRef.current = ctl
    let reply: Awaited<ReturnType<typeof sendMessage>> | null = null
    try {
      ;[reply] = await Promise.all([
        sendMessage(text, { signal: ctl.signal }),
        new Promise<void>((r) => setTimeout(r, THINK_MS)),
      ])
    } catch {
      reply = null // sendMessage failed: nothing to speak; fall through to 'listening'
    } finally {
      if (alive.current) setBusy(false)
    }
    if (!alive.current) return
    if (reply?.text) speak(reply.text) // state -> speaking; CharacterTile clears it back to idle
    else setCharacterState('listening')
  }

  if (!open) {
    return (
      <button className="tap-to-talk" onClick={openTalk}>
        Tap to talk
      </button>
    )
  }

  return (
    <div className="char-chat">
      <div ref={logRef} className="char-transcript" role="log" aria-live="polite" aria-label="Conversation">
        {messages.length === 0 && (
          <div className="char-chips">
            {SUGGESTIONS.map((s) => (
              <button key={s} className="btn btn-ghost btn-sm char-chip" onClick={() => void submit(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`char-msg char-msg-${m.role}`} data-role={m.role}>
            {m.text}
            {m.unverified && <span className="char-msg-note"> (AI reply, not checked)</span>}
            {m.notice && <span className="char-msg-note"> {m.notice}</span>}
          </div>
        ))}
      </div>
      <div className="char-input-row">
        <textarea
          ref={inputRef}
          rows={1}
          value={input}
          aria-label="Message"
          onChange={(e) => setInput(e.target.value.slice(0, CHAT_LIMITS.INPUT_CAP))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              void submit(input)
            } else if (e.key === 'Escape') closeTalk()
          }}
          placeholder='Try "start a 25 minute timer called report draft"'
        />
        <button className="btn btn-primary btn-sm" onClick={() => void submit(input)} disabled={busy}>
          Say
        </button>
      </div>
      <div className="char-chat-foot">
        <span className="char-counter">
          {input.length}/{CHAT_LIMITS.INPUT_CAP}
        </span>
        <button className="btn btn-ghost btn-sm" onClick={clearChat}>
          Clear conversation
        </button>
        <button className="btn btn-ghost btn-sm" onClick={closeTalk}>
          Close
        </button>
      </div>
    </div>
  )
}
