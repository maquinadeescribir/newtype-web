import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { useChatStore } from '../../store/useChatStore'
import { currentSelfContext } from './selfRequest'
import type { ChatRequest } from '../../types/chat'
import { useAiSettings } from './aiSettings'
import { LocalProvider } from './local'
import { sendMessage } from './orchestrator'
import { CHAT_URL, RemoteError, RemoteProvider, WORKER_BASE, selectProvider } from './remote'

const ROOT = resolve(process.cwd())

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|css|html|json|map)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

const KEY_PATTERNS = [/\bsk-[A-Za-z0-9_-]{16,}/, /AIza[0-9A-Za-z_-]{30,}/, /Bearer sk/, /api_key=/i]

function req(text = 'tell me something odd about owls'): ChatRequest {
  return { text, selfContext: currentSelfContext(), preamble: '', history: [] }
}
const json = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

function setAi(token: string | null, optIn: boolean) {
  useAiSettings.setState({ token, optIn })
}
function setOnline(v: boolean) {
  Object.defineProperty(navigator, 'onLine', { value: v, configurable: true })
}
const abortable = (_u: string, init: RequestInit) =>
  new Promise<Response>((_r, rej) => {
    if (init.signal!.aborted) rej(new DOMException('a', 'AbortError'))
    init.signal!.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))
  })

beforeEach(() => {
  setAi(null, false)
  setOnline(true)
  useChatStore.getState().clear()
  useAppStore.setState({ timers: [], log: [] } as never)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setOnline(true)
})

describe('T-PR-03a no key in bundle or source', () => {
  it('src/ has no key patterns', () => {
    for (const f of walk(join(ROOT, 'src'))) {
      const text = readFileSync(f, 'utf8')
      for (const re of KEY_PATTERNS) expect(re.test(text), `${f} matches ${re}`).toBe(false)
    }
  })
  it('dist/ has no key patterns (when built)', (ctx) => {
    const dist = join(ROOT, 'dist')
    // Precondition: needs `npm run build` first. Skip explicitly (visible in the report) rather than vacuously pass.
    if (!existsSync(dist)) {
      console.warn('SKIPPED: dist/ missing — run `npm run build` to enable the dist key scan')
      return ctx.skip()
    }
    for (const f of walk(dist)) {
      const text = readFileSync(f, 'utf8')
      for (const re of KEY_PATTERNS) expect(re.test(text), `${f} matches ${re}`).toBe(false)
    }
  })
  it('fetch is only called with the Worker URL', async () => {
    const f = vi.fn(async (..._a: unknown[]) => json({ text: 'ok' }))
    await new RemoteProvider({ fetchImpl: f as never, getToken: () => 'tok' }).chat(req())
    expect(f).toHaveBeenCalledTimes(1)
    for (const call of f.mock.calls) expect(String(call[0]).startsWith(WORKER_BASE)).toBe(true)
    expect(f.mock.calls[0][0]).toBe(CHAT_URL)
  })
})

describe('T-PR-04 provider selection', () => {
  it('no token -> local', () => {
    expect(selectProvider()).toBeInstanceOf(LocalProvider)
  })
  it('token but opt-in off -> local', () => {
    setAi('tok', false)
    expect(selectProvider()).toBeInstanceOf(LocalProvider)
  })
  it('offline -> local', () => {
    setAi('tok', true)
    setOnline(false)
    expect(selectProvider()).toBeInstanceOf(LocalProvider)
  })
  it('token + opt-in + online -> remote', async () => {
    setAi('tok', true)
    const p = selectProvider()
    expect(p).toBeInstanceOf(RemoteProvider)
    expect(await p.available()).toBe(true)
  })
})

describe('T-PR-05 remote failures throw RemoteError', () => {
  const run = (fetchImpl: unknown, timeoutMs?: number, signal?: AbortSignal) =>
    new RemoteProvider({ fetchImpl: fetchImpl as never, getToken: () => 'tok', timeoutMs }).chat(req(), signal)

  it.each([
    ['500', async () => json({}, 500)],
    ['429', async () => json({}, 429)],
    ['network reject', async () => Promise.reject(new TypeError('fail'))],
    ['invalid json', async () => ({ ok: true, status: 200, json: async () => Promise.reject(new SyntaxError('bad')) }) as unknown as Response],
    ['wrong shape', async () => json({ nope: 1 })],
  ])('%s', async (_n, f) => {
    await expect(run(f)).rejects.toBeInstanceOf(RemoteError)
  })

  it('empty text never produces a blank bubble', async () => {
    const provider = new RemoteProvider({ fetchImpl: (async () => json({ text: '' })) as never, getToken: () => 'tok' })
    await sendMessage('tell me something odd about owls', { provider })
    const last = useChatStore.getState().messages.slice(-1)[0]
    expect(last.role).toBe('assistant')
    expect(last.text.trim().length).toBeGreaterThan(0)
  })

  it('timeout -> RemoteError timeout', async () => {
    vi.useFakeTimers()
    const p = run(abortable, 50).catch((e) => e)
    await vi.advanceTimersByTimeAsync(60)
    const e = await p
    expect(e).toBeInstanceOf(RemoteError)
    expect((e as Error).message).toBe('timeout')
  })

  it('T-PR-05b pre-aborted signal: cancelled, exactly one assistant reply', async () => {
    const ctl = new AbortController()
    ctl.abort()
    await expect(run(abortable, undefined, ctl.signal)).rejects.toBeTruthy()
    const reply = await sendMessage('tell me something odd about owls', {
      provider: new RemoteProvider({ fetchImpl: abortable as never, getToken: () => 'tok' }),
      signal: ctl.signal,
    })
    expect(reply.cancelled).toBe(true)
    expect(useChatStore.getState().messages.filter((m) => m.role === 'assistant')).toHaveLength(1)
  })

  it('T-PR-05b abort in flight propagates (not reported as timeout)', async () => {
    const ctl = new AbortController()
    const p = run(abortable, undefined, ctl.signal).catch((e) => e)
    ctl.abort()
    const e = await p
    expect(e).not.toBeInstanceOf(RemoteError)
    expect((e as Error).name).toBe('AbortError')
  })

  it('remote failure degrades to local with a notice', async () => {
    const reply = await sendMessage('tell me something odd about owls', {
      provider: new RemoteProvider({ fetchImpl: (async () => json({}, 500)) as never, getToken: () => 'tok' }),
    })
    expect(reply.source).toBe('local')
    expect(reply.text.trim()).not.toBe('')
    expect(reply.notice).toBeTruthy()
  })
})

describe('T-PR-10 remote replies are text only', () => {
  it.each(['{"action":"deleteTimer"}', '/delete all'])('%s is inert text', async (payload) => {
    useAppStore.getState().createTimer('keep me', 10)
    const before = JSON.stringify(useAppStore.getState().timers)
    const p = new RemoteProvider({ fetchImpl: (async () => json({ text: payload })) as never, getToken: () => 'tok' })
    const r = await p.chat(req())
    expect(r.source).toBe('remote')
    expect(r.unverified).toBe(true)
    expect(JSON.stringify(useAppStore.getState().timers)).toBe(before)
    await sendMessage('tell me something odd about owls', { provider: p })
    expect(JSON.stringify(useAppStore.getState().timers)).toBe(before)
  })
})
