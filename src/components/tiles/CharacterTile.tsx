import { useEffect, type CSSProperties } from 'react'
import { useAppStore } from '../../store/useAppStore'
import type { DayPart } from '../../types'
import { bodyDoubleScenes } from '../character/art/openai-scenes'
import CharacterChat from '../character/CharacterChat'
import { useReaction } from '../character/useReaction'
import { REACTION_BURST } from '../character/reactions'
import '../character/character.css'

// FR-DP-02: per-day-part body-double scene (v1: emoji + label + accent, layered over the art).
const DAY_PART_SCENE: Record<DayPart, { emoji: string; label: string; accent: string }> = {
  morning: { emoji: '☕', label: 'waking up', accent: '#ffb347' },
  ready: { emoji: '🎒', label: 'ready to go', accent: '#66bb6a' },
  commuteTo: { emoji: '🚆', label: 'on the train', accent: '#4fc3f7' },
  work: { emoji: '💼', label: 'focus', accent: '#81c784' },
  commuteFrom: { emoji: '🚆', label: 'heading home', accent: '#ba68c8' },
  evening: { emoji: '🛋️', label: 'winding down', accent: '#ff8a65' },
  off: { emoji: '🌿', label: 'off duty', accent: '#a5d6a7' },
}

export default function CharacterTile() {
  const characterState = useAppStore((s) => s.characterState)
  const dayPart = useAppStore((s) => s.dayPart)
  const characterSpeech = useAppStore((s) => s.characterSpeech)
  const setCharacterState = useAppStore((s) => s.setCharacterState)
  const clearSpeech = useAppStore((s) => s.clearSpeech)
  const timers = useAppStore((s) => s.timers)

  const { reaction, seq } = useReaction()

  const anyRunning = timers.some((timer) => timer.status === 'running')
  const effectiveState = characterState === 'idle' && anyRunning ? 'working' : characterState

  useEffect(() => {
    if (!characterSpeech) return
    const ms = Math.min(6000, 1800 + characterSpeech.length * 45)
    const timeout = setTimeout(() => {
      clearSpeech()
      setCharacterState(anyRunning ? 'working' : 'idle')
    }, ms)
    return () => clearTimeout(timeout)
  }, [characterSpeech, clearSpeech, setCharacterState, anyRunning])

  return (
    <div
      className="char-scene"
      data-daypart={dayPart}
      data-scene={dayPart}
      data-state={effectiveState}
      data-reaction={reaction ?? 'none'}
      style={{ '--scene-accent': DAY_PART_SCENE[dayPart].accent } as CSSProperties}
    >
      {(() => {
        const Scene = bodyDoubleScenes[dayPart]
        return <Scene />
      })()}
      {reaction && (
        <span key={seq} className="char-burst" aria-hidden="true">
          {REACTION_BURST[reaction]}
        </span>
      )}
      <div className="char-vignette" aria-hidden="true" />
      <div className="char-daypart" role="status" aria-label={`Scene: ${DAY_PART_SCENE[dayPart].label}`}>
        <span className="char-daypart-emoji" aria-hidden="true">
          {DAY_PART_SCENE[dayPart].emoji}
        </span>
        <span>{DAY_PART_SCENE[dayPart].label}</span>
      </div>

      {characterSpeech && <div className="char-speech">{characterSpeech}</div>}

      <CharacterChat />
    </div>
  )
}
