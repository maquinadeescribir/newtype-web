import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAiSettings } from './aiSettings'
import { OLLAMA_CHAT_URL, OLLAMA_MODELS_URL } from './endpoints'
import { LocalProvider } from './local'
import { selectProvider } from './remote'
import { OllamaError, OllamaProvider, buildOllamaPayload, listOllamaModels } from './ollama'
import { currentSelfContext } from './selfRequest'
import type { ChatRequest } from '../../types/chat'

function req(text = 'hello'): ChatRequest {
  return { text, selfContext: currentSelfContext(), preamble: '', history: [] }
}
const json = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

beforeEach(() => {
  useAiSettings.setState({ token: null, optIn: false, backend: 'remote', ollamaModel: '', ollamaSecret: 's3cret' })
})

describe('OllamaProvider (proxied)', () => {
  it('selectProvider returns OllamaProvider when backend is ollama and opted in', async () => {
    useAiSettings.setState({ backend: 'ollama', optIn: true })
    const p = selectProvider()
    expect(p).toBeInstanceOf(OllamaProvider)
    expect(await p.available()).toBe(true)
  })

  it('selectProvider falls back to local when ollama selected but opt-in is off', () => {
    useAiSettings.setState({ backend: 'ollama', optIn: false })
    expect(selectProvider()).toBeInstanceOf(LocalProvider)
  })

  it('buildOllamaPayload carries system + history + capped user text', () => {
    const r = req('what is next')
    r.history = [{ role: 'user', text: 'hi' }]
    const p = buildOllamaPayload(r, 'mistral')
    expect(p.model).toBe('mistral')
    expect(Array.isArray(p.messages)).toBe(true)
    expect(p.messages[p.messages.length - 1]).toEqual({ role: 'user', content: 'what is next' })
    expect(typeof p.system).toBe('string')
  })

  it('chat posts to the proxy and returns { text, source: ollama }', async () => {
    const f = vi.fn(async (..._a: unknown[]) => json({ text: 'hi there' }))
    const p = new OllamaProvider({ fetchImpl: f as never, getModel: () => 'mistral' })
    const r = await p.chat(req())
    expect(f).toHaveBeenCalledTimes(1)
    expect(f.mock.calls[0][0]).toBe(OLLAMA_CHAT_URL)
    const init = f.mock.calls[0][1] as { headers?: Record<string, string> }
    expect(init.headers?.authorization).toBe('Bearer s3cret')
    expect(r).toMatchObject({ text: 'hi there', source: 'ollama', unverified: true })
  })

  it('chat without a secret throws no-secret', async () => {
    useAiSettings.setState({ ollamaSecret: '' })
    const p = new OllamaProvider({ getModel: () => 'mistral' })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('non-2xx throws OllamaError', async () => {
    const p = new OllamaProvider({
      fetchImpl: (async () => json({}, 500)) as never,
      getModel: () => 'mistral',
    })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('empty text is rejected, never a blank bubble', async () => {
    const p = new OllamaProvider({
      fetchImpl: (async () => json({ text: '' })) as never,
      getModel: () => 'mistral',
    })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('listOllamaModels hits the proxy models endpoint and returns names', async () => {
    const f = vi.fn(async (..._a: unknown[]) => json({ models: ['mistral', 'llama3'] }))
    expect(await listOllamaModels(f as never)).toEqual(['mistral', 'llama3'])
    expect(f.mock.calls[0][0]).toBe(OLLAMA_MODELS_URL)
  })
})
