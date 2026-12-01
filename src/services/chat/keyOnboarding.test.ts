import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { useTrustGraphStore } from '../../store/useTrustGraphStore'
import { useAiSettings } from './aiSettings'
import { registerKey, removeKey } from './keyOnboarding'
import { KEY_URL, RemoteProvider, buildRemotePayload, selectProvider } from './remote'
import { buildRequest } from './selfRequest'

function dump(): string {
  let s = ''
  for (let i = 0; i < localStorage.length; i++) s += localStorage.getItem(localStorage.key(i)!) + ' | '
  return s
}
const PASTED = 'sk-pasted-key-123'
const res = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body }) as unknown as Response

beforeEach(() => {
  localStorage.clear()
  useAiSettings.setState({ token: null, optIn: false })
  useAppStore.setState({ timers: [], log: [] } as never)
})

describe('T-PR-03b / T-PR-06 key registration', () => {
  it('sends the key in exactly one POST and persists only the opaque token', async () => {
    const f = vi.fn(async (..._a: unknown[]) => res({ token: 'opaque-abc' }))
    const r = await registerKey(PASTED, f as never)
    expect(r).toEqual({ ok: true })
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe(KEY_URL)
    expect((f.mock.calls[0][1] as RequestInit).method).toBe('POST')
    expect(useAiSettings.getState().token).toBe('opaque-abc')
    expect(useAiSettings.getState().optIn).toBe(false) // saving a key must NOT switch AI chat on

    const all = dump()
    expect(all).toContain('opaque-abc')
    expect(all).not.toContain(PASTED)
    expect(JSON.stringify(useAiSettings.getState())).not.toContain(PASTED)
  })

  it('rejected key stores nothing', async () => {
    const r = await registerKey(PASTED, (async () => res({}, 401)) as never)
    expect(r.ok).toBe(false)
    expect(useAiSettings.getState().token).toBeNull()
    expect(dump()).not.toContain(PASTED)
  })

  it('empty key makes no request', async () => {
    const f = vi.fn()
    expect((await registerKey('   ', f as never)).ok).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })

  it('removeKey sends DELETE and clears the token', async () => {
    useAiSettings.setState({ token: 'opaque-abc', optIn: true })
    const f = vi.fn(async (..._a: unknown[]) => res({}))
    await removeKey(f as never)
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe(KEY_URL)
    expect((f.mock.calls[0][1] as RequestInit).method).toBe('DELETE')
    expect(useAiSettings.getState().token).toBeNull()
    expect(useAiSettings.getState().optIn).toBe(false)
  })

  it('removeKey clears local token even when DELETE rejects', async () => {
    useAiSettings.setState({ token: 'opaque-abc', optIn: true })
    await expect(removeKey((async () => Promise.reject(new Error('down'))) as never)).resolves.toBeUndefined()
    expect(useAiSettings.getState().token).toBeNull()
  })
})

describe('T-PR-07 consent and payload preview', () => {
  it('opt-in defaults to false and gates the remote provider', async () => {
    expect(useAiSettings.getState().optIn).toBe(false)
    useAiSettings.setState({ token: 'opaque-abc' })
    expect(selectProvider().id).toBe('local')
    useAiSettings.getState().setOptIn(true)
    expect(selectProvider().id).toBe('remote')
  })

  it('payload has exactly the documented shape and is what goes on the wire', async () => {
    const req = buildRequest('what is next')
    const payload = buildRemotePayload(req)
    expect(Object.keys(payload).sort()).toEqual(['context', 'history', 'system', 'text'])
    expect(Object.keys(payload.context).sort()).toEqual(['dayPart', 'runningTimers'])
    expect(payload.history.length).toBeLessThanOrEqual(10)

    const f = vi.fn(async (..._a: unknown[]) => res({ text: 'ok' }))
    await new RemoteProvider({ fetchImpl: f as never, getToken: () => 't' }).chat(req)
    expect((f.mock.calls[0][1] as RequestInit).body).toBe(JSON.stringify(payload))
  })

  it('history is capped at 10 turns', () => {
    const req = buildRequest('x')
    req.history = Array.from({ length: 25 }, (_, i) => ({ role: 'user' as const, text: `t${i}` }))
    expect(buildRemotePayload(req).history).toHaveLength(10)
  })
})

describe('T-PR-08 data minimization', () => {
  it('no raw log, food, weight, body-scan or trust entries leave the device', () => {
    const s = useAppStore.getState()
    s.logEvent('app', 'SECRETLOG-aaa')
    s.addFood('SECRETFOOD-bbb', 'lunch' as never)
    s.addWeight(187.25, 'lb' as never)
    s.addBodyEntry({ part: 'SECRETBODY-ccc', partLabel: 'SECRETBODY-ccc', feeling: 'SECRETFEEL-ddd', color: '#fff', category: 'x' } as never)
    const t = useTrustGraphStore.getState()
    t.addPerson({ id: 'p1', name: 'SECRETPERSON-eee' })
    t.addClaim({ id: 'c1', text: 'SECRETCLAIM-fff', domains: ['health'], sourceId: 'p1', credential: 'social-post' } as never)

    const req = buildRequest('hello')
    expect(JSON.stringify(req.selfContext)).toContain('SECRETLOG-aaa') // seeded for real
    const wire = JSON.stringify(buildRemotePayload(req))
    for (const needle of ['SECRETLOG', 'SECRETFOOD', '187.25', 'SECRETBODY', 'SECRETFEEL', 'SECRETPERSON', 'SECRETCLAIM']) {
      expect(wire).not.toContain(needle)
    }
  })
})
