import { todayKey } from '../../../lib/util'
import type { Check, ChoiceOption, Intent } from '../types'
import type { Norm } from '../normalize'
import { cleanLabel, fail, findByName, okc, st } from './util'

const ADD_VERB = /\b(log|add|drink|drank|had|another|got|have|\+1|plus|more|one)\b/i
const REMOVE = /^(?:please\s+)?(?:remove|undo|delete|subtract|minus|take off)\b/i
const STATUS = /\bhow (?:much|many)\b|\b(?:today|count|so far)\b\s*\??$/i

function counter(kind: 'water' | 'coffee', words: RegExp, noun: string): Intent[] {
  const key = kind === 'water' ? 'waterLog' : 'coffeeLog'
  const count = () => (st()[key] as Record<string, number>)[todayKey()] ?? 0
  const has = (n: Norm) => words.test(n.clean) && !/\b(good deed|good thing|goals?|fidget|hyperfix\w*|stim|deed)\b/i.test(n.clean)
  return [
    {
      id: `${kind}.add`,
      tiles: [kind],
      examples: kind === 'water' ? ['drink water', 'log a glass of water', 'had 2 glasses of water', 'water'] : ['log a coffee', 'had a coffee', 'add coffee', 'another cup of coffee'],
      touches: [key],
      match: (n) => {
        if (!has(n) || REMOVE.test(n.clean) || STATUS.test(n.clean) || /\btimer\b/i.test(n.clean)) return null
        const toks = n.clean.split(/\s+/).length
        const cnt = new RegExp(`(\\d+)\\s*(?:glass(?:es)?|cups?|bottles?|mugs?)?\\s*(?:of\\s+)?(?:${words.source})`, 'i').exec(n.clean)
        const count = cnt ? Number(cnt[1]) : 1
        if (ADD_VERB.test(n.clean)) return { score: 0.88, slots: { count } }
        return toks <= 2 ? { score: 0.7, slots: { count } } : null
      },
      check: (s) => (Number(s.count) < 1 || Number(s.count) > 10 ? fail('Log 1 to 10 at a time.') : okc(s)),
      run: (s) => {
        for (let i = 0; i < Number(s.count); i++) (kind === 'water' ? st().addWater : st().addCoffee)()
        return `${noun}: ${count()} today.`
      },
    },
    {
      id: `${kind}.remove`,
      tiles: [kind],
      examples: [`remove a ${kind}`, `undo ${kind}`, `delete one ${kind}`],
      touches: [key],
      match: (n) => (has(n) && REMOVE.test(n.clean) ? { score: 0.9, slots: {} } : null),
      run: () => {
        if (kind === 'water') st().removeWater()
        else st().removeCoffee()
        return `${noun}: ${count()} today.`
      },
    },
    {
      id: `${kind}.status`,
      tiles: [kind],
      examples: [`how much ${kind} today`, `how many ${kind === 'water' ? 'glasses of water' : 'coffees'} have I had`, `${kind} count`],
      match: (n) => (has(n) && (STATUS.test(n.clean) || /\bcount\b/i.test(n.clean)) && !REMOVE.test(n.clean) ? { score: 0.9, slots: {} } : null),
      run: () => `${noun}: ${count()} today.`,
    },
  ]
}

const mealNow = () => {
  const h = new Date().getHours()
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : 'dinner'
}

const foodIntent: Intent = {
  id: 'food.add',
  tiles: ['food'],
  examples: ['ate pasta for lunch', 'log food: eggs and toast', 'I had a sandwich', 'add snack almonds'],
  touches: ['foodEntries'],
  noSplit: true,
  match: (n) => {
    const b = /^(?:log|add|note)\s+(?:a\s+)?(?:food|meal|snack|breakfast|lunch|dinner)\s*[:\-]?\s*(.+)$/i.exec(n.clean)
    const a = /^(?:i\s+)?(?:just\s+)?(?:ate|eaten|had|eat)\s+(.+)$/i.exec(n.clean)
    const m = b ?? a
    if (!m) return null
    const meal = /\bfor\s+(breakfast|lunch|dinner|supper|snack|brunch)\s*$/i.exec(m[1])
    const text = cleanLabel(m[1].replace(/\bfor\s+(breakfast|lunch|dinner|supper|snack|brunch)\s*$/i, ''), 80)
    const kindWord = /^(?:log|add|note)\s+(?:a\s+)?(breakfast|lunch|dinner|snack)\b/i.exec(n.clean)
    return { score: b ? 0.9 : 0.7, slots: { text, meal: (meal?.[1] ?? kindWord?.[1] ?? mealNow()).toLowerCase() } }
  },
  check: (s) => (String(s.text ?? '').length ? okc(s) : fail('What did you eat?')),
  run: (s) => {
    st().addFood(String(s.text), String(s.meal))
    return `Logged ${s.meal}: ${s.text}.`
  },
}

const weightIntent: Intent = {
  id: 'weight.add',
  tiles: ['weight'],
  examples: ['I weigh 182 lb', 'weighed 80 kg', 'log weight 175', 'weight is 79.5 kg'],
  touches: ['weightEntries'],
  match: (n) => {
    const m = /^(?:i\s+)?(?:weigh(?:ed)?|weight(?:\s+(?:is|was))?|log weight|scale(?:\s+(?:says|said))?)\s*[:\-]?\s*(\d+(?:\.\d+)?)\s*(lbs?|pounds?|kgs?|kilos?|kilograms?)?$/i.exec(n.clean)
    if (!m) return null
    const u = m[2]?.toLowerCase()
    return { score: 0.9, slots: { value: Number(m[1]), unit: u ? (u.startsWith('k') ? 'kg' : 'lb') : undefined } }
  },
  check: (s) => {
    const unit = (s.unit as string | undefined) ?? (st().units === 'metric' ? 'kg' : 'lb')
    const v = Number(s.value)
    const [lo, hi] = unit === 'kg' ? [20, 450] : [40, 1000]
    return v < lo || v > hi ? fail(`${v} ${unit} is out of range.`) : okc({ ...s, unit })
  },
  run: (s) => {
    st().addWeight(Number(s.value), s.unit as 'kg' | 'lb')
    return `Logged weight: ${s.value} ${s.unit}.`
  },
}

// ---- routine items (tile "med"; user-facing word is always "routine") ----
const ROUTINE_RX = /^(?:i\s+)?(?:just\s+)?(took|taken|take|had|logged?)\s+(?:my\s+|the\s+)?(.+?)(?:\s+(?:dose|pill|pills|now|today))*$/i

function routineNames(): string {
  return st().medications.map((m) => m.name).join(', ') || 'none'
}

const routineTake: Intent = {
  id: 'routine.take',
  tiles: ['med'],
  examples: ['took my vitamin', 'taken my vitamin', 'logged my vitamin', 'had my vitamin d'],
  touches: ['medications'],
  match: (n) => {
    const m = ROUTINE_RX.exec(n.clean)
    if (!m) return null
    const q = m[2]
    const hits = findByName(q, st().medications, (x) => x.name)
    if (hits.length) return { score: 0.9, slots: { q } }
    if (/^(took|taken)$/i.test(m[1]) && /\bmy\b/i.test(n.clean)) return { score: 0.65, slots: { q } }
    return null
  },
  check: (s): Check => {
    if (s.id) return okc(s)
    const q = String(s.q)
    const hits = findByName(q, st().medications, (x) => x.name)
    if (!hits.length) return fail(`No routine item called "${q}". You have: ${routineNames()}.`)
    if (hits.length > 1) {
      const options: ChoiceOption[] = hits.map((h) => ({ label: h.name, intentId: 'routine.take', slots: { id: h.id, name: h.name } }))
      return { ok: false, reply: 'Ambiguous.', clarify: { prompt: `Which one? ${hits.map((h, i) => `${i + 1}) ${h.name}`).join(', ')}`, options } }
    }
    return okc({ ...s, id: hits[0].id, name: hits[0].name })
  },
  run: (s) => {
    st().logMed(String(s.id))
    return `Logged ${s.name}.`
  },
}

const routineStatus: Intent = {
  id: 'routine.status',
  tiles: ['med'],
  examples: ['routine status', 'what is on my routine', 'show my routine', 'what routine items are due'],
  match: (n) => (/\broutine\b/i.test(n.clean) && /\b(status|due|left|list|show|what|which)\b/i.test(n.clean) ? { score: 0.85, slots: {} } : null),
  run: () => {
    const ms = st().medications
    if (!ms.length) return 'No routine items.'
    const day = todayKey()
    return ms.map((m) => `${m.name}: ${m.lastTakenAt && todayKey(new Date(m.lastTakenAt)) === day ? 'done' : 'not yet'}`).join('. ') + '.'
  },
}

// ---- goals ----
const goalQ = (s: string) => s.replace(/\b(complete|completed|finish|finished|done|with|achieved|mark|as|the|my|goal|delete|remove|drop)\b/gi, ' ').replace(/\s+/g, ' ').trim()

function goalResolve(s: { id?: string | number | undefined; q?: string | number | undefined }, intentId: string, verb: string): Check {
  if (s.id) return okc({ ...s } as never)
  const q = String(s.q ?? '')
  const goals = st().goals
  const hits = q ? findByName(q, goals, (g) => g.title) : goals
  if (!hits.length) return fail(q ? `No goal matches "${q}".` : 'No goals.')
  if (hits.length > 1) {
    const options: ChoiceOption[] = hits.map((g) => ({ label: g.title, intentId, slots: { id: g.id, title: g.title } }))
    return { ok: false, reply: 'Ambiguous.', clarify: { prompt: `Which goal to ${verb}? ${hits.map((g, i) => `${i + 1}) ${g.title}`).join(', ')}`, options } }
  }
  return okc({ id: hits[0].id, title: hits[0].title })
}

const goalIntents: Intent[] = [
  {
    id: 'goal.add',
    tiles: ['goals'],
    examples: ['add goal: finish the report', 'new goal ship sprint 3', 'create a goal learn rust'],
    touches: ['goals'],
    noSplit: true,
    match: (n) => {
      const m = /^(?:add|new|create|set)\s+(?:a\s+)?(?:new\s+)?goal\s*[:\-]?\s*(.+)$/i.exec(n.clean)
      return m ? { score: 0.92, slots: { title: cleanLabel(m[1], 80) } } : null
    },
    run: (s) => {
      st().addGoal({ title: String(s.title), why: '', priority: 2, status: 'active', actionSuggestion: '' })
      return `Goal added: ${s.title}.`
    },
  },
  {
    id: 'goal.complete',
    tiles: ['goals'],
    examples: ['complete goal report', 'finished the report goal', 'mark goal learn rust as done'],
    touches: ['goals'],
    match: (n) => (/^(?:complete|finish|finished|done with|achieved|mark)\b/i.test(n.clean) && /\bgoals?\b/i.test(n.clean) ? { score: 0.9, slots: { q: goalQ(n.clean) } } : null),
    check: (s) => goalResolve(s, 'goal.complete', 'complete'),
    run: (s) => {
      st().updateGoal(String(s.id), { status: 'completed' })
      return `Goal completed: ${s.title}.`
    },
  },
  {
    id: 'goal.delete',
    tiles: ['goals'],
    examples: ['delete goal report', 'remove the report goal', 'drop goal learn rust'],
    touches: ['goals'],
    destructive: true,
    match: (n) => (/^(?:delete|remove|drop)\b/i.test(n.clean) && /\bgoals?\b/i.test(n.clean) ? { score: 0.9, slots: { q: goalQ(n.clean) } } : null),
    check: (s) => {
      const c = goalResolve(s, 'goal.delete', 'delete')
      return c.ok ? okc(c.slots, `Delete goal "${c.slots.title}"?`) : c
    },
    run: (s) => {
      st().deleteGoal(String(s.id))
      return `Deleted goal: ${s.title}.`
    },
  },
  {
    id: 'goal.list',
    tiles: ['goals'],
    examples: ['what are my goals', 'show my goals', 'list goals'],
    match: (n) => (/^(?:what|which|show|list)\b.*\bgoals?\b/i.test(n.clean) ? { score: 0.88, slots: {} } : null),
    run: () => {
      const gs = st().goals.filter((g) => g.status !== 'completed')
      return gs.length ? gs.map((g) => g.title).join('. ') + '.' : 'No active goals.'
    },
  },
]

export const trackerIntents: Intent[] = [
  ...counter('water', /\b(?:water|hydrat\w*)\b/i, 'Water'),
  ...counter('coffee', /\b(?:coffees?|espresso|latte|cappuccino|caffeine)\b/i, 'Coffee'),
  foodIntent,
  weightIntent,
  routineTake,
  routineStatus,
  ...goalIntents,
]
