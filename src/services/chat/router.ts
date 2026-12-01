import { CHAT_LIMITS } from '../../types/chat'
import { INTENTS } from './catalog'
import { normalize, parseDuration, type Norm } from './normalize'
import { st } from './catalog/util'
import type { Check, ChoiceOption, Intent, Outcome, Parse, Slots, SnapKey } from './types'
import { useAppStore } from '../../store/useAppStore'

export const FALLBACK_EXAMPLES = ['start a 25 minute timer called report draft', 'drink water', 'what was I doing?']

/** Stealth: the word "med/medication" never reaches the screen. */
export function stealth(s: string): string {
  return s.replace(/\bmedications?\b/gi, 'routine').replace(/\bmeds?\b/gi, 'routine')
}
export function say(s: string, cap: number = CHAT_LIMITS.REPLY_CAP): string {
  const t = stealth(s).replace(/\s+/g, ' ').trim()
  return t.length > cap ? t.slice(0, cap - 1).trimEnd() + '…' : t
}

export function fallbackText(): string {
  return say(`Not sure what to run. Try: ${FALLBACK_EXAMPLES.map((e) => `"${e}"`).join(', ')}.`)
}

// ---------- parsing (pure given store state) ----------

export function parseOne(n: Norm, intents: Intent[] = INTENTS): Parse {
  const hits = intents
    .map((intent) => ({ intent, m: intent.match(n) }))
    .filter((x): x is { intent: Intent; m: NonNullable<typeof x.m> } => !!x.m && x.m.score >= CHAT_LIMITS.CONFIDENCE)
    .sort((a, b) => b.m.score - a.m.score)
  if (!hits.length) return { type: 'none' }
  const [top, second] = hits
  if (top.m.ask) return { type: 'ambiguous', prompt: top.m.ask.prompt, options: top.m.ask.options }
  if (second && top.intent.id !== second.intent.id && top.m.score - second.m.score < CHAT_LIMITS.MARGIN) {
    return {
      type: 'ambiguous',
      prompt: `${top.intent.id} or ${second.intent.id}?`,
      options: [top, second].map((h) => ({ label: h.intent.id, intentId: h.intent.id, slots: h.m.slots })),
    }
  }
  if (top.m.missing)
    return { type: 'missing', intent: top.intent, slots: top.m.slots, slot: top.m.missing.slot, prompt: top.m.missing.prompt }
  return { type: 'intent', intent: top.intent, slots: top.m.slots, score: top.m.score }
}

export function parseIntent(text: string, intents: Intent[] = INTENTS): Parse {
  return parseOne(normalize(text), intents)
}

const VERB_PREFIX = /^(log|add|start|set|drink|had|ate|took|delete|remove|pause|resume|open|show)\b/i

export function splitCommands(clean: string): string[] {
  const parts = clean.split(/\s*(?:,|;|\band then\b|\bthen\b|\band\b|\balso\b)\s*/i).map((p) => p.trim()).filter(Boolean)
  return parts.length >= 2 ? parts : []
}

function parseParts(clean: string, intents: Intent[]): Extract<Parse, { type: 'intent' }>[] | null {
  const parts = splitCommands(clean)
  if (parts.length < 2) return null
  const verb = VERB_PREFIX.exec(parts[0])?.[1]
  const out: Extract<Parse, { type: 'intent' }>[] = []
  for (let i = 0; i < parts.length; i++) {
    let p = parseOne(normalize(parts[i]), intents)
    if (p.type !== 'intent' && i > 0 && verb) p = parseOne(normalize(`${verb} ${parts[i]}`), intents)
    if (p.type !== 'intent') return null
    out.push(p)
  }
  const ns = out.filter((p) => p.intent.noSplit).map((p) => p.intent.id)
  if (new Set(ns).size < ns.length) return null
  return out
}

// ---------- session (pending state + undo) ----------

type Pending =
  | { kind: 'confirm'; intent: Intent; slots: Slots }
  | { kind: 'slot'; intent: Intent; slots: Slots; slot: string }
  | { kind: 'choose'; options: ChoiceOption[] }

interface UndoEntry {
  intentId: string
  restore: () => void
}

export interface Session {
  pending: Pending | null
  undo: UndoEntry[]
}
export const createSession = (): Session => ({ pending: null, undo: [] })
let defaultSession = createSession()
export const resetSession = () => {
  defaultSession = createSession()
}

function snapshot(keys: SnapKey[]): () => void {
  const s = st() as unknown as Record<string, unknown>
  const all = Array.from(new Set<string>([...keys, 'log']))
  const saved: Record<string, unknown> = {}
  for (const k of all) saved[k] = s[k]
  return () => useAppStore.setState(saved as never)
}

const YES = /^(yes|y|yep|yeah|yup|confirm|do it|ok|okay|sure)$/i
const NO = /^(no|n|nope|cancel|never ?mind|stop|abort)$/i

function execute(intent: Intent, slots: Slots, session: Session): Outcome {
  const restore = intent.touches ? snapshot(intent.touches) : null
  const reply = say(intent.run(slots))
  if (restore) session.undo = [...session.undo, { intentId: intent.id, restore }].slice(-20)
  return { kind: 'executed', reply, intentId: intent.id, undoable: !!restore }
}

const runCheck = (intent: Intent, slots: Slots): Check => (intent.check ? intent.check(slots) : { ok: true, slots })

function gate(intent: Intent, slots: Slots, session: Session): Outcome {
  const c = runCheck(intent, slots)
  if (!c.ok) {
    if (c.clarify) {
      session.pending = { kind: 'choose', options: c.clarify.options }
      return { kind: 'clarify', reply: say(c.clarify.prompt), intentId: intent.id }
    }
    return { kind: 'rejected', reply: say(c.reply), intentId: intent.id }
  }
  if (intent.destructive || c.confirm) {
    session.pending = { kind: 'confirm', intent, slots: c.slots }
    return { kind: 'confirm', reply: say(`${c.confirm ?? 'Confirm?'} Say yes to confirm or no to cancel.`), intentId: intent.id }
  }
  return execute(intent, c.slots, session)
}

function applyParse(p: Parse, session: Session): Outcome {
  switch (p.type) {
    case 'none':
      return { kind: 'none', reply: fallbackText() }
    case 'ambiguous':
      session.pending = { kind: 'choose', options: p.options }
      return { kind: 'clarify', reply: say(p.prompt) }
    case 'missing':
      session.pending = { kind: 'slot', intent: p.intent, slots: p.slots, slot: p.slot }
      return { kind: 'clarify', reply: say(p.prompt), intentId: p.intent.id }
    case 'intent':
      return gate(p.intent, p.slots, session)
  }
}

export function handle(text: string, session: Session = defaultSession, intents: Intent[] = INTENTS): Outcome {
  const n = normalize(text.slice(0, CHAT_LIMITS.INPUT_CAP))
  if (!n.clean) return { kind: 'none', reply: fallbackText() }
  const pending = session.pending
  if (pending) {
    session.pending = null
    if (pending.kind === 'confirm') {
      if (YES.test(n.clean)) return execute(pending.intent, pending.slots, session)
      if (NO.test(n.clean)) return { kind: 'cancelled', reply: 'Cancelled.' }
    } else if (NO.test(n.clean)) {
      return { kind: 'cancelled', reply: 'Cancelled.' }
    } else if (pending.kind === 'choose') {
      const idx = /^[1-9]$/.test(n.clean) ? Number(n.clean) - 1 : -1
      const opt =
        pending.options[idx] ??
        pending.options.find((o) => o.label.toLowerCase().split(/\s+/).some((w) => w.length > 2 && n.lower.includes(w)) )
      const it = opt && intents.find((i) => i.id === opt.intentId)
      if (opt && it) return gate(it, opt.slots, session)
    } else if (pending.kind === 'slot') {
      const probe = parseOne(n, intents)
      if (probe.type === 'none' && pending.slot === 'minutes') {
        const d = parseDuration(n.clean)
        const num = /^\d+(?:\.\d+)?$/.test(n.clean) ? Number(n.clean) : d ? d.minutes : null
        if (num !== null) return gate(pending.intent, { ...pending.slots, minutes: num }, session)
      }
    }
    // anything else: pending dropped, treat as a fresh command
  }
  if (/^(undo|undo that|take that back|revert)$/i.test(n.clean)) {
    const last = session.undo[session.undo.length - 1]
    if (!last) return { kind: 'rejected', reply: 'Nothing to undo.' }
    session.undo = session.undo.slice(0, -1)
    last.restore()
    return { kind: 'undone', reply: 'Undone.', intentId: last.intentId }
  }
  const parsed = n.clean.length ? parseParts(n.clean, intents) : null
  const multi = parsed ? parsed.slice(0, CHAT_LIMITS.MAX_MULTI) : null
  const dropped = parsed ? parsed.length - (multi?.length ?? 0) : 0
  if (multi) {
    const checks = multi.map((p) => runCheck(p.intent, p.slots))
    const bad = checks.findIndex((c) => !c.ok || c.confirm || multi[checks.indexOf(c)].intent.destructive)
    if (bad >= 0) return gate(multi[bad].intent, multi[bad].slots, session)
    const replies: string[] = []
    let undoable = false
    multi.forEach((p, i) => {
      const c = checks[i]
      const o = execute(p.intent, c.ok ? c.slots : p.slots, session)
      if (o.kind === 'executed') {
        replies.push(o.reply)
        undoable ||= o.undoable
      }
    })
    const note = dropped > 0 ? ` Only the first ${CHAT_LIMITS.MAX_MULTI} commands ran; ${dropped} ignored.` : ''
    return { kind: 'executed', reply: say(replies.join(' '), CHAT_LIMITS.REPLY_CAP - note.length) + note, intentId: multi.map((m) => m.intent.id).join('+'), undoable }
  }
  return applyParse(parseOne(n, intents), session)
}
