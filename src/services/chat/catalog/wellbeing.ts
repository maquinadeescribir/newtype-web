import { BODY_PARTS, FEELINGS } from '../../../data/body'
import { AYUDA_MODES } from '../../../data/ayudame'
import { ENV_FACTORS } from '../../../data/env'
import type { Check, ChoiceOption, Intent } from '../types'
import { cleanLabel, fail, findByName, okc, st } from './util'

// ---- body scan ----
const ALIAS: Record<string, string> = { tummy: 'stomach', belly: 'stomach', feet: 'foot', legs: 'leg', arms: 'arm', hands: 'hand', skull: 'head' }
const SIDED = new Set(BODY_PARTS.map((p) => /^[lr]-(.+)$/.exec(p.id)?.[1]).filter((x): x is string => !!x))
const PLAIN = BODY_PARTS.filter((p) => !/^[lr]-/.test(p.id)).flatMap((p) =>
  [p.id, ...p.label.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2)].map((w) => [w, p.id] as const),
)

function findPart(lower: string): { id?: string; base?: string } | null {
  const words = lower.split(/[^a-z]+/).map((w) => ALIAS[w] ?? w)
  const side = /\bleft\b/.test(lower) ? 'l' : /\bright\b/.test(lower) ? 'r' : null
  for (const w of words) {
    const base = w.replace(/s$/, '')
    if (SIDED.has(base)) return side ? { id: `${side}-${base}` } : { base }
    const hit = PLAIN.find(([k]) => k === w)
    if (hit) return { id: hit[1] }
  }
  return null
}
const VERB_FEEL: [RegExp, string][] = [
  [/\b(?:hurts?|hurting|pain|painful|aches?|aching)\b/, 'Dull ache'],
  [/\bsore\b/, 'Sore'],
]
function findFeeling(lower: string) {
  const labelHit = FEELINGS.find((f) => {
    const l = f.label.toLowerCase().replace(/[^a-z ]/g, '').trim()
    return l.length > 3 && new RegExp(`\\b${l}\\b`).test(lower)
  })
  if (labelHit) return labelHit
  for (const [rx, label] of VERB_FEEL) if (rx.test(lower)) return FEELINGS.find((f) => f.label === label)
  return undefined
}

const bodyLog: Intent = {
  id: 'body.log',
  tiles: ['bodyscan'],
  examples: ['my head hurts', 'left arm is sore', 'log body: stomach cramp', 'my right foot is throbbing'],
  touches: ['bodyEntries'],
  match: (n) => {
    const headache = /\bheadache\b/.test(n.lower)
    const part = headache ? { id: 'head' } : findPart(n.lower)
    const feeling = headache ? FEELINGS.find((f) => f.label === 'Headache') ?? FEELINGS.find((f) => f.label === 'Dull ache') : findFeeling(n.lower)
    if (!part || !feeling) return null
    const strong = /^(?:my|log body)\b/.test(n.lower) || headache
    return { score: strong ? 0.86 : 0.7, slots: { ...part, feeling: feeling.label } as never }
  },
  check: (s): Check => {
    if (!s.id) {
      const options: ChoiceOption[] = (['l', 'r'] as const).map((d) => ({ label: d === 'l' ? 'Left' : 'Right', intentId: 'body.log', slots: { id: `${d}-${s.base}`, feeling: s.feeling } }))
      return { ok: false, reply: 'Which side?', clarify: { prompt: 'Left or right?', options } }
    }
    const p = BODY_PARTS.find((x) => x.id === s.id)
    const f = FEELINGS.find((x) => x.label === s.feeling)
    return p && f ? okc({ ...s, partLabel: p.label }) : fail('Unknown body part.')
  },
  run: (s) => {
    const f = FEELINGS.find((x) => x.label === s.feeling)!
    st().addBodyEntry({ part: String(s.id), partLabel: String(s.partLabel), feeling: f.label, color: f.color, category: f.category })
    return `Logged ${s.partLabel}: ${f.label.toLowerCase()}.`
  },
}

// ---- sensory environment ----
const ENV_ALIAS: Record<string, string> = { noise: 'sound', lighting: 'light', crowd: 'people', crowds: 'people', odor: 'smell', odour: 'smell' }
const envIntents: Intent[] = [
  {
    id: 'env.set',
    tiles: ['env'],
    examples: ['set sound to 4', 'noise level 3', 'light is 2', 'set smell level 5'],
    touches: ['envLevels'],
    match: (n) => {
      const m = /\b(sound|noise|lighting|light|people|crowds?|motion|smell|odou?r)\b\D{0,16}?(\d+)\b/i.exec(n.clean)
      if (!m) return null
      const id = ENV_ALIAS[m[1].toLowerCase()] ?? m[1].toLowerCase()
      return ENV_FACTORS.some((f) => f.id === id) ? { score: 0.86, slots: { id, level: Number(m[2]) } } : null
    },
    check: (s) => (Number(s.level) < 1 || Number(s.level) > 5 ? fail('Levels run 1 to 5.') : okc(s)),
    run: (s) => {
      st().setEnvLevel(String(s.id), Number(s.level))
      return `${String(s.id)[0].toUpperCase()}${String(s.id).slice(1)} set to ${s.level} of 5.`
    },
  },
  {
    id: 'env.save',
    tiles: ['env'],
    examples: ['save environment reading', 'log my environment', 'record the env reading'],
    match: (n) => (/^(?:save|log|record)\b/i.test(n.clean) && /\b(?:environment|env|reading)\b/i.test(n.clean) ? { score: 0.88, slots: {} } : null),
    run: () => {
      st().saveEnvReading()
      return 'Environment reading saved.'
    },
  },
]

// ---- support, good things, deeds ----
const AYUDA_WORDS: [string, RegExp][] = [
  ['panic', /\bpanic/i], ['shutdown', /\bshut(?:down| ?ting down)\b/i], ['overload', /\boverload/i], ['anxiety', /\banxi/i],
  ['dissociation', /\bdissociat/i], ['rage', /\brage\b/i],
]
const ayudaModeFor = (clean: string): string | undefined => AYUDA_WORDS.find(([, re]) => re.test(clean))?.[0]
const ayudame: Intent = {
  id: 'ayudame.open',
  tiles: ['ayudame'],
  examples: ["I'm overloaded", 'having a panic attack', "I'm shutting down", 'I need help, meltdown'],
  match: (n) => (/\b(?:overload(?:ed)?|overwhelm(?:ed)?|panic(?:king)?|anxiety|anxious|shutdown|shutting down|meltdown|dissociat\w*|spiral(?:ing)?)\b/i.test(n.clean) ? { score: 0.86, slots: { mode: ayudaModeFor(n.clean) } } : null),
  run: (s) => {
    st().setActivePanel('ayudame')
    const step = AYUDA_MODES.find((m) => m.id === s.mode)?.steps[0]
    return step ? `Opening Ayudame. Step 1: ${step}` : 'Opening Ayudame.'
  },
}

const textAfter = (rx: RegExp) => (n: { clean: string }) => {
  const m = rx.exec(n.clean)
  return m ? cleanLabel(m[1], 120) : null
}
const goodThingText = textAfter(/^(?:log|add|note|save)?\s*(?:a\s+)?good thing\s*[:\-]?\s*(.+)$/i)
const goodDeedText = textAfter(/^(?:log|add|note|new)\s+(?:a\s+)?good deed\s*[:\-]?\s*(.+)$/i)

const goodIntents: Intent[] = [
  {
    id: 'goodthing.add',
    tiles: ['goodthings'],
    examples: ['good thing: shipped the build', 'log a good thing: walked outside', 'add good thing sunshine'],
    touches: ['goodThings'],
    noSplit: true,
    match: (n) => {
      const t = goodThingText(n)
      return t ? { score: 0.9, slots: { text: t } } : null
    },
    run: (s) => {
      st().addGoodThing(String(s.text))
      return `Saved: ${s.text}.`
    },
  },
  {
    id: 'gooddeed.add',
    tiles: ['gooddeeds'],
    examples: ['add good deed: call mom', 'log a good deed water the plants', 'new good deed email Sam'],
    touches: ['goodDeeds'],
    noSplit: true,
    match: (n) => {
      const t = goodDeedText(n)
      return t ? { score: 0.9, slots: { text: t } } : null
    },
    run: (s) => {
      st().addGoodDeed(String(s.text))
      return `Deed added: ${s.text}.`
    },
  },
  {
    id: 'gooddeed.toggle',
    tiles: ['gooddeeds'],
    examples: ['mark good deed call mom done', 'complete good deed email Sam', 'check off the deed water plants'],
    touches: ['goodDeeds'],
    match: (n) =>
      /^(?:mark|check off|complete|finish)\b/i.test(n.clean) && /\bdeed\b/i.test(n.clean)
        ? { score: 0.88, slots: { q: n.clean.replace(/\b(mark|check off|complete|finish|good|deed|the|as|done|a)\b/gi, ' ').replace(/\s+/g, ' ').trim() } }
        : null,
    check: (s) => {
      if (s.id) return okc(s)
      const hits = findByName(String(s.q), st().goodDeeds, (d) => d.text)
      if (!hits.length) return fail(`No deed matches "${s.q}".`)
      if (hits.length > 1) {
        const options: ChoiceOption[] = hits.map((d) => ({ label: d.text, intentId: 'gooddeed.toggle', slots: { id: d.id, text: d.text } }))
        return { ok: false, reply: 'Ambiguous.', clarify: { prompt: `Which one? ${hits.map((d, i) => `${i + 1}) ${d.text}`).join(', ')}`, options } }
      }
      return okc({ id: hits[0].id, text: hits[0].text })
    },
    run: (s) => {
      st().toggleGoodDeed(String(s.id))
      return `Toggled: ${s.text}.`
    },
  },
]

// ---- stim, fidgets, hyperfixation, scroll, units ----
const miscIntents: Intent[] = [
  {
    id: 'stim.fav',
    tiles: ['stim'],
    examples: ['add stim favorite: rocking', 'stim fav humming', 'save stim favourite weighted blanket'],
    touches: ['stimFavs'],
    noSplit: true,
    match: (n) => {
      const t = textAfter(/^(?:add|save|log)?\s*stim\s+fav(?:ou?rite)?\s*[:\-]?\s*(.+)$/i)(n)
      return t ? { score: 0.9, slots: { text: t } } : null
    },
    run: (s) => {
      st().addStimFav(String(s.text))
      return `Saved stim: ${s.text}.`
    },
  },
  {
    id: 'edc.fidget',
    tiles: ['edc'],
    examples: ['add fidget: cube in desk drawer', 'new fidget spinner at my bag', 'add fidget ring'],
    touches: ['fidgets'],
    noSplit: true,
    match: (n) => {
      const m = /^(?:add|new|log)\s+(?:a\s+)?fidget\s*[:\-]?\s*(.+)$/i.exec(n.clean)
      if (!m) return null
      const p = /^(.+?)\s+(?:in|at|on)\s+(.+)$/i.exec(m[1])
      return { score: 0.9, slots: { name: cleanLabel(p ? p[1] : m[1], 60), location: cleanLabel(p ? p[2] : '', 60) } }
    },
    run: (s) => {
      st().addFidget(String(s.name), String(s.location))
      return `Fidget added: ${s.name}.`
    },
  },
  {
    id: 'hyperfixation.set',
    tiles: ['hyperfixation'],
    examples: ['my hyperfixation is synthesizers', "I'm hyperfixating on rust", 'set hyperfixation: birds'],
    touches: ['hyperfixation'],
    noSplit: true,
    match: (n) => {
      const t = textAfter(/^(?:i\s*am|i'?m)?\s*(?:my\s+)?(?:hyperfixat(?:ion|ing)|set hyperfixation)\s*(?:is|on|:|-)?\s*(.+)$/i)(n)
      return t ? { score: 0.9, slots: { topic: t } } : null
    },
    run: (s) => {
      st().setHyperfixation(String(s.topic))
      return `Hyperfixation: ${s.topic}.`
    },
  },
  {
    id: 'hyperfixation.clear',
    tiles: ['hyperfixation'],
    examples: ['clear hyperfixation', 'done with my hyperfixation', 'reset hyperfixation'],
    touches: ['hyperfixation'],
    destructive: true,
    match: (n) => (/\bhyperfixation\b/i.test(n.clean) && /^(?:clear|reset|remove|done with|end|stop)\b/i.test(n.clean) ? { score: 0.9, slots: {} } : null),
    check: (s) => (st().hyperfixation ? okc(s, 'Clear the current hyperfixation and its items?') : fail('No hyperfixation set.')),
    run: () => {
      st().clearHyperfixation()
      return 'Hyperfixation cleared.'
    },
  },
  {
    id: 'scroll.status',
    tiles: ['scroll'],
    examples: ['how long have I been scrolling', 'scroll time', 'how much scrolling today'],
    match: (n) => (/\bscroll(?:ing)?\b/i.test(n.clean) && /\b(?:how|time|much|long)\b/i.test(n.clean) && !/^(?:reset|clear|zero)\b/i.test(n.clean) ? { score: 0.88, slots: {} } : null),
    run: () => `Scroll time: ${Math.round(st().scrollTimeMs / 60000)} min.`,
  },
  {
    id: 'scroll.reset',
    tiles: ['scroll'],
    examples: ['reset scroll time', 'reset scrolling time', 'clear scroll time'],
    touches: ['scrollTimeMs'],
    match: (n) => (/\bscroll(?:ing)?\b/i.test(n.clean) && /^(?:reset|clear|zero)\b/i.test(n.clean) ? { score: 0.9, slots: {} } : null),
    run: () => {
      st().resetScrollTime()
      return 'Scroll time reset.'
    },
  },
  {
    id: 'units.set',
    tiles: ['weight'],
    examples: ['use metric units', 'switch to imperial', 'set units to metric'],
    touches: ['units'],
    match: (n) => {
      const m = /\b(metric|imperial)\b/i.exec(n.clean)
      return m && /\b(?:use|switch|set|change|units)\b/i.test(n.clean) ? { score: 0.9, slots: { u: m[1].toLowerCase() } } : null
    },
    run: (s) => {
      st().setUnits(s.u as 'metric' | 'imperial')
      return `Units: ${s.u}.`
    },
  },
]

export const wellbeingIntents: Intent[] = [bodyLog, ...envIntents, ayudame, ...goodIntents, ...miscIntents]
