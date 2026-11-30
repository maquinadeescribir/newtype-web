// Self / consciousness loop (Sprint 1): who am I · where am I · what am I doing ·
// what was I doing · what am I going to do. Pure functions only: no store import,
// no storage/network, and no clock read except the default `now` parameter.
import type { CharacterState, DayPart, Goal, LogEntry, LogKind, Medication, Timer } from '../types'
import { LOG_CAP } from '../constants/log'

export { LOG_CAP }

/** Number of log entries ingested for Q4 ("what was I doing?"). */
export const SELF_LOG_WINDOW = 10

const GENERIC_USER = 'you'
const APP_NAME = 'Saw'
const MAX_TEXT = 80
const MAX_LIST = 5

export interface SelfInput {
  log: LogEntry[] // newest-first by convention; the builder still sorts by `at` desc (see T31)
  characterState: CharacterState
  lastActivity: string
  lastActivityAt: number | null
  dayPart: DayPart
  goals: Goal[]
  timers: Timer[]
  medications: Medication[]
  leaveTime?: string
  userName?: string
  location?: string | null
}

export interface SelfLogEntry {
  at: number
  kind: LogKind
  text: string
}

export interface SelfContext {
  who: { persona: 'Saw'; user: string }
  where: { app: string; dayPart: DayPart; dayPartLabel: string; location: string | null }
  doing: { state: CharacterState; activity: string | null; activeTimers: string[] }
  was: { entries: SelfLogEntry[]; lastActivity: string | null; lastActivityAt: number | null }
  next: { goals: string[]; upcoming: string[] }
  generatedAt: number
}

const DAY_PART_LABELS: Record<DayPart, string> = {
  morning: 'morning, getting going',
  ready: 'ready to head out',
  commuteTo: 'commuting to work',
  work: 'at work',
  commuteFrom: 'commuting home',
  evening: 'evening',
  off: 'off duty',
}

function dayPartLabel(dayPart: DayPart): string {
  const known = (DAY_PART_LABELS as Record<string, string | undefined>)[dayPart]
  if (known) return known
  const raw = typeof dayPart === 'string' ? dayPart.trim() : ''
  return raw || 'unknown'
}

function startOfDay(ms: number): number {
  const d = new Date(ms)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function nonEmpty(s: string | null | undefined): string | null {
  if (typeof s !== 'string') return null
  return s.trim() === '' ? null : s
}

/**
 * T31 decision: the builder does NOT trust input order. It sorts a copy by `at`
 * descending (stable, so ties keep input order) so output is always newest-first.
 * The input array is never mutated.
 */
function atKey(e: { at?: unknown }): number {
  return typeof e?.at === 'number' && Number.isFinite(e.at) ? e.at : -Infinity
}

function recentEntries(log: LogEntry[] | undefined): SelfLogEntry[] {
  const src = Array.isArray(log) ? log : []
  return [...src]
    .sort((a, b) => atKey(b) - atKey(a))
    .slice(0, SELF_LOG_WINDOW)
    .map((e) => ({ at: e.at, kind: e.kind, text: e.text }))
}

function orderedGoals(goals: Goal[] | undefined): string[] {
  const src = Array.isArray(goals) ? goals : []
  return src
    .filter((g) => g.status === 'active')
    .sort((a, b) => a.priority - b.priority || a.createdAt - b.createdAt)
    .map((g) => g.title)
}

function upcomingItems(input: SelfInput, now: number): string[] {
  const out: string[] = []
  const dayStart = startOfDay(now)
  const meds = Array.isArray(input.medications) ? input.medications : []
  for (const m of meds) {
    if (!m.scheduleTime || typeof m.scheduleTime !== 'string') continue
    if (typeof m.name !== 'string' || m.name.trim() === '') continue
    if (m.lastTakenAt != null && m.lastTakenAt >= dayStart) continue
    out.push(`${m.name} on my routine at ${m.scheduleTime}`)
  }
  if (input.leaveTime && (input.dayPart === 'morning' || input.dayPart === 'ready')) {
    out.push(`leave at ${input.leaveTime}`)
  }
  return out
}

export function buildSelfContext(input: SelfInput, now: number = Date.now()): SelfContext {
  const timers = Array.isArray(input.timers) ? input.timers : []
  const userName = typeof input.userName === 'string' ? input.userName.trim() : ''
  const activity = nonEmpty(input.lastActivity)
  return {
    who: { persona: 'Saw', user: userName || GENERIC_USER },
    where: {
      app: APP_NAME,
      dayPart: input.dayPart,
      dayPartLabel: dayPartLabel(input.dayPart),
      location: nonEmpty(input.location) ?? null,
    },
    doing: {
      state: input.characterState,
      activity,
      activeTimers: timers.filter((t) => t.status === 'running').map((t) => t.label),
    },
    was: {
      entries: recentEntries(input.log),
      lastActivity: activity,
      lastActivityAt: input.lastActivityAt ?? null,
    },
    next: { goals: orderedGoals(input.goals), upcoming: upcomingItems(input, now) },
    generatedAt: now,
  }
}

// ---- monologue -------------------------------------------------------------

/** Single-line, plain text: collapse whitespace, drop markdown/JSON/HTML punctuation, scrub junk tokens, cap length. */
function cleanText(text: unknown, max: number = MAX_TEXT): string {
  const s = typeof text === 'string' ? text : ''
  const flat = s
    .replace(/[*`#<>{}[\]]/g, '')
    .replace(/\b(?:undefined|null|NaN)\b|object Object/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + '…' : flat
}

function ago(now: number, at: number | null): string {
  if (at == null || !Number.isFinite(at)) return ''
  const min = Math.floor(Math.max(0, now - at) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

const STATE_PHRASE: Record<CharacterState, string> = {
  idle: 'idle',
  listening: 'listening',
  thinking: 'thinking',
  working: 'working',
  speaking: 'speaking',
  'checking-in': 'checking in',
  alert: 'on alert',
}

const MAX_MONOLOGUE = 2000

/** Deterministic size bound (NF-7): shrink per-field cap, then log window, until it fits. */
export function renderMonologue(ctx: SelfContext): string {
  for (const logN of [SELF_LOG_WINDOW, 5, 3, 1, 0]) {
    for (let max = MAX_TEXT; max >= 10; max -= 10) {
      const out = renderOnce(ctx, max, logN)
      if (out.length <= MAX_MONOLOGUE) return out
    }
  }
  return renderOnce(ctx, 10, 0).slice(0, MAX_MONOLOGUE)
}

function renderOnce(ctx: SelfContext, max: number, logN: number): string {
  const clean = (t: unknown) => cleanText(t, max)
  const user = clean(ctx.who.user) || GENERIC_USER
  const who = `I am ${ctx.who.persona}, your body double, and I am here with ${user}.`

  const loc = clean(ctx.where.location)
  const where = `I am in ${clean(ctx.where.app) || APP_NAME}, it is ${clean(ctx.where.dayPartLabel) || 'unknown'}, and ${
    loc ? `my location is ${loc}` : 'my location is unknown'
  }.`

  const act = clean(ctx.doing.activity)
  const timers = ctx.doing.activeTimers.slice(0, MAX_LIST).map(clean).filter(Boolean)
  const state = STATE_PHRASE[ctx.doing.state] ?? 'present'
  const doing =
    `I am ${state}` +
    (act ? ` and I am working on ${act}` : ' and I am not on anything specific') +
    (timers.length ? `, with timers running: ${timers.join(', ')}.` : ', with no timers running.')

  const parts: string[] = []
  const lastAct = clean(ctx.was.lastActivity)
  if (lastAct) {
    const t = ago(ctx.generatedAt, ctx.was.lastActivityAt)
    parts.push(`I was last on ${lastAct}${t ? ` (${t})` : ''}`)
  }
  const entries = (Array.isArray(ctx.was.entries) ? ctx.was.entries : []).slice(0, logN)
  if (entries.length) {
    parts.push(`my recent log says ${entries.map((e) => `${clean(e.kind) || 'event'}: ${clean(e.text) || 'no details'}`).join('; ')}`)
  }
  const was = parts.length ? `I was doing this: ${parts.join('; ')}.` : 'I was doing nothing recorded yet.'

  const goals = ctx.next.goals.slice(0, MAX_LIST).map(clean).filter(Boolean)
  const upcoming = ctx.next.upcoming.slice(0, MAX_LIST).map(clean).filter(Boolean)
  const nextParts: string[] = []
  if (goals.length) nextParts.push(`work on my goals: ${goals.join(', ')}`)
  if (upcoming.length) nextParts.push(`handle what is coming up: ${upcoming.join(', ')}`)
  const next = nextParts.length
    ? `I am going to ${nextParts.join(', and ')}.`
    : 'I am going to wait for a goal or routine, nothing planned yet.'

  return [who, where, doing, was, next].join('\n')
}
