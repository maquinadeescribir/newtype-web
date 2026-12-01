/** Text normalisation for the intent router. Pure. */
export interface Norm {
  raw: string
  /** Case-preserved, emoji/punctuation stripped, number words before units converted. */
  clean: string
  lower: string
  question: boolean
}

const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19,
}
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const UNIT = '(?:minutes?|mins?|hours?|hrs?|seconds?|secs?|pounds?|lbs?|kilos?|kilograms?|kgs?|glass(?:es)?|cups?)'
const ONES_RE = Object.keys(ONES).join('|')
const TENS_RE = Object.keys(TENS).join('|')

export function convertNumberWords(s: string): string {
  let t = s
  t = t.replace(new RegExp(`\\b(\\d+|${ONES_RE}) and a half (?:hours?|hrs?)\\b`, 'gi'), (_m, n: string) => `${(ONES[n.toLowerCase()] ?? Number(n)) * 60 + 30} minutes`)
  t = t.replace(/\b(?:an?|one) (?:hour|hr) and a half\b/gi, '90 minutes')
  t = t.replace(/\bhalf an? (?:hour|hr)\b|\ba half[- ]hour\b/gi, '30 minutes')
  t = t.replace(/\ban? (?:hour|hr)\b/gi, '60 minutes')
  t = t.replace(/\ban? minute\b/gi, '1 minute')
  const tensOnes = new RegExp(`\\b(${TENS_RE})(?:[\\s-]+(${ONES_RE}))?(?=\\s*${UNIT}\\b)`, 'gi')
  t = t.replace(tensOnes, (_m, a: string, b?: string) => String(TENS[a.toLowerCase()] + (b ? ONES[b.toLowerCase()] : 0)))
  const ones = new RegExp(`\\b(${ONES_RE})(?=\\s*${UNIT}\\b)`, 'gi')
  t = t.replace(ones, (_m, a: string) => String(ONES[a.toLowerCase()]))
  return t
}

export function normalize(raw: string): Norm {
  const original = typeof raw === 'string' ? raw : ''
  let s = original.normalize('NFKC')
  s = s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')
  s = s.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, ' ')
  s = s.replace(/[\u0000-\u001F\u007F]/g, ' ')
  const question = /\?\s*$/.test(s.trim())
  s = s.replace(/[^\p{L}\p{N}\s.:'\-,/+]/gu, ' ')
  s = convertNumberWords(s)
  s = s.replace(/\s+/g, ' ').trim()
  s = s.replace(/^[\s.,:\-]+|[\s.,:\-]+$/g, '')
  return { raw: original, clean: s, lower: s.toLowerCase(), question }
}

/** Parse "25 minutes", "1.5 hours", "90 sec". Returns minutes and the matched span. */
export function parseDuration(s: string): { minutes: number; span: string } | null {
  const m = /(\d+(?:\.\d+)?)\s*[-]?\s*(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/i.exec(s)
  if (!m) return null
  const n = Number(m[1])
  const u = m[2].toLowerCase()
  const minutes = u.startsWith('h') ? n * 60 : u.startsWith('s') ? n / 60 : n
  return { minutes, span: m[0] }
}
