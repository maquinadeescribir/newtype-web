import type { Intent, Slots, Check, ChoiceOption } from '../types'
import { parseDuration, type Norm } from '../normalize'
import { cleanLabel, fail, findByName, fmtMs, okc, st } from './util'

export const MAX_TIMERS = 12
export const MIN_MIN = 1
export const MAX_MIN = 1440

const TIMER_WORD = /\b(timer|countdown|pomodoro)\b/i
const LEAD_MANAGE = /^(?:please\s+|can you\s+|could you\s+)?(pause|hold|freeze|stop|resume|continue|unpause|delete|remove|cancel|clear|kill|dismiss|list|show|check|status|what|which|any|how)\b/i

function labelFrom(clean: string, durSpan: string | undefined, word: RegExp, dflt: string): string {
  const rest = durSpan ? clean.replace(durSpan, ' ').replace(/\s+/g, ' ').trim() : clean
  const m1 = /\b(?:called|named|labell?ed|titled|for|about)\s+(.+)$/i.exec(rest)
  if (m1) return cleanLabel(m1[1]) || dflt
  const m2 = new RegExp(`${word.source}\\s*[:\\-]?\\s*(.+)$`, 'i').exec(rest)
  if (m2) return cleanLabel(m2[m2.length - 1].replace(/^(?:for|called|named|to|of|:|-)(?:\s+|$)/i, '')) || dflt
  return dflt
}

const fmtMin = (m: number) => (Number.isInteger(m) ? String(m) : m.toFixed(1))

function eligible(status: 'running' | 'paused' | 'any') {
  return st().timers.filter((t) => status === 'any' || t.status === status)
}

function query(rest: string): string {
  return rest.replace(/\b(the|my|a|an|timers?|stopwatch|it|please|called|named|now)\b/gi, ' ').replace(/\s+/g, ' ').trim()
}

function resolve(intentId: string, verb: string, status: 'running' | 'paused' | 'any', q: string, none: string): Check {
  if (/^all\b|\ball\b/i.test(q)) return fail('One at a time. Name the timer.')
  const pool = eligible(status)
  const hits = q ? findByName(q, pool, (t) => t.label) : pool
  if (!hits.length) return fail(q ? `No timer matches "${q}".` : none)
  if (hits.length === 1) return okc({ id: hits[0].id, label: hits[0].label })
  const options: ChoiceOption[] = hits.map((t) => ({ label: t.label, intentId, slots: { id: t.id, label: t.label } }))
  return {
    ok: false,
    reply: 'Ambiguous.',
    clarify: { prompt: `Which one to ${verb}? ${hits.map((t, i) => `${i + 1}) ${t.label}`).join(', ')}`, options },
  }
}

function manage(n: Norm, verbs: RegExp, needWord: boolean, bare: RegExp | null, score: number) {
  const m = new RegExp(`^(?:please\\s+|can you\\s+|could you\\s+)?(${verbs.source})\\b(.*)$`, 'i').exec(n.clean)
  if (!m) return null
  const rest = m[2]
  const hasWord = /\b(timers?|stopwatch)\b/i.test(rest)
  if (needWord && !hasWord) return null
  if (!hasWord && bare && !bare.test(n.clean)) {
    // allow "pause <label>" only when a timer matches
    const q = query(rest)
    if (!q || !findByName(q, st().timers, (t) => t.label).length) return null
  }
  return { score, slots: { q: query(rest) } as Slots }
}

export const timerIntents: Intent[] = [
  {
    id: 'timer.start',
    tiles: ['timer'],
    examples: ['start a 25 minute timer called report draft', 'set a timer for 10 minutes', 'timer 15 min stretch break', 'an hour and a half timer for deep work'],
    touches: ['timers'],
    match: (n) => {
      if (!TIMER_WORD.test(n.clean) || LEAD_MANAGE.test(n.clean) || /\bstopwatch\b/i.test(n.clean)) return null
      const pomodoro = /\bpomodoro\b/i.test(n.clean)
      const d = parseDuration(n.clean)
      const label = labelFrom(n.clean, d?.span, /\b(?:timer|countdown|pomodoro)\b/, pomodoro ? 'pomodoro' : 'focus')
      const minutes = d ? d.minutes : pomodoro ? 25 : undefined
      if (minutes === undefined) {
        const bare = /\btimer\s+(\d+(?:\.\d+)?)\b/i.exec(n.clean)
        if (bare) return { score: 0.85, slots: { minutes: Number(bare[1]), label: labelFrom(n.clean.replace(bare[1], ' '), undefined, /\b(?:timer|countdown)\b/, 'focus') } }
        return { score: 0.8, slots: { label }, missing: { slot: 'minutes', prompt: 'How many minutes?' } }
      }
      return { score: 0.9, slots: { minutes, label } }
    },
    check: (s) => {
      const minutes = Number(s.minutes)
      if (!Number.isFinite(minutes) || minutes < MIN_MIN || minutes > MAX_MIN) return fail(`Timers run ${MIN_MIN} to ${MAX_MIN} minutes.`)
      if (st().timers.length >= MAX_TIMERS) return fail('Too many timers. Delete one first.')
      return okc({ ...s, minutes, label: cleanLabel(String(s.label ?? 'focus')) || 'focus' })
    },
    run: (s) => {
      st().createTimer(String(s.label), Number(s.minutes))
      return `${fmtMin(Number(s.minutes))} minute timer started for ${s.label}.`
    },
  },
  {
    id: 'timer.stopwatch',
    tiles: ['timer'],
    examples: ['start a stopwatch', 'stopwatch called deep work', 'begin a stopwatch for reading'],
    touches: ['timers'],
    match: (n) => {
      if (!/\bstopwatch\b/i.test(n.clean) || LEAD_MANAGE.test(n.clean)) return null
      return { score: 0.9, slots: { label: labelFrom(n.clean, undefined, /\bstopwatch\b/, 'stopwatch') } }
    },
    check: (s) => (st().timers.length >= MAX_TIMERS ? fail('Too many timers. Delete one first.') : okc({ ...s, label: cleanLabel(String(s.label)) || 'stopwatch' })),
    run: (s) => {
      st().createStopwatch(String(s.label))
      return `Stopwatch started: ${s.label}.`
    },
  },
  {
    id: 'timer.pause',
    tiles: ['timer'],
    examples: ['pause the timer', 'pause the report timer', 'stop the stretch timer', 'hold my stopwatch'],
    touches: ['timers'],
    match: (n) => manage(n, /pause|hold|freeze|stop/, false, /^(?:please\s+)?pause\b(?:\s+(?:it|that|the timer|timer))?$/i, 0.88) ?? null,
    check: (s) => s.id ? okc(s) : resolve('timer.pause', 'pause', 'running', String(s.q ?? ''), 'No timers running.'),
    run: (s) => {
      st().pauseTimer(String(s.id))
      return `Paused ${s.label}.`
    },
  },
  {
    id: 'timer.resume',
    tiles: ['timer'],
    examples: ['resume the timer', 'resume the report timer', 'continue my stopwatch', 'unpause the stretch timer'],
    touches: ['timers'],
    match: (n) => manage(n, /resume|continue|unpause/, false, /^(?:please\s+)?(?:resume|unpause)\b(?:\s+(?:it|that|the timer|timer))?$/i, 0.88),
    check: (s) => s.id ? okc(s) : resolve('timer.resume', 'resume', 'paused', String(s.q ?? ''), 'No paused timers.'),
    run: (s) => {
      st().resumeTimer(String(s.id))
      return `Resumed ${s.label}.`
    },
  },
  {
    id: 'timer.delete',
    tiles: ['timer'],
    examples: ['delete the report timer', 'remove my stretch timer', 'cancel the timer', 'kill the stopwatch'],
    touches: ['timers'],
    destructive: true,
    match: (n) => manage(n, /delete|remove|cancel|clear|kill|dismiss/, true, null, 0.9),
    check: (s) => {
      const c = s.id ? okc(s) : resolve('timer.delete', 'delete', 'any', String(s.q ?? ''), 'No timers to delete.')
      return c.ok ? okc(c.slots, `Delete timer "${c.slots.label}"?`) : c
    },
    run: (s) => {
      st().deleteTimer(String(s.id))
      return `Deleted ${s.label}.`
    },
  },
  {
    id: 'timer.status',
    tiles: ['timer'],
    examples: ['what timers do I have', 'show my timers', 'how much time is left', 'any timers running'],
    match: (n) =>
      /^(?:what|which|show|list|any|how many|check)\b.*\b(timers?|stopwatch(?:es)?)\b/i.test(n.clean) || /\bhow (?:much|long)\b.*\b(?:left|remaining)\b/i.test(n.clean)
        ? { score: 0.88, slots: {} }
        : null,
    run: () => {
      const ts = st().timers
      if (!ts.length) return 'No timers.'
      return ts
        .map((t) => {
          const time = t.type === 'stopwatch' ? `${fmtMs(t.elapsedMs)} elapsed` : `${fmtMs(t.remainingMs)} left`
          return `${t.label} ${time}${t.status === 'paused' ? ' (paused)' : ''}`
        })
        .join('. ') + '.'
    },
  },
]
