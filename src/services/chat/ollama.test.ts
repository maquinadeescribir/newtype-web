import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAiSettings } from './aiSettings'
import { LocalProvider } from './local'
import { selectProvider } from './remote'
import { OLLAMA_BASE, OllamaError, OllamaProvider, buildOllamaPayload, listOllamaModels } from './ollama'
import { currentSelfContext } from './selfRequest'
import type { ChatRequest } from '../../types/chat'

function req(text = 'hello'): ChatRequest {
  return { text, selfContext: currentSelfContext(), preamble: '', history: [] }
}
const json = (body: unknown, status = 200) =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response

beforeEach(() => {
  useAiSettings.setState({ token: null, optIn: false, backend: 'remote', ollamaModel: '', ollamaBase: 'http://localhost:11434' })
})

describe('OllamaProvider', () => {
  it('selectProvider returns OllamaProvider when backend is ollama and opt-in', async () => {
    useAiSettings.setState({ backend: 'ollama', optIn: true })
    const p = selectProvider()
    expect(p).toBeInstanceOf(OllamaProvider)
    expect(await p.available()).toBe(true)
  })

  it('selectProvider falls back to local when ollama selected but opt-in off', () => {
    useAiSettings.setState({ backend: 'ollama', optIn: false })
    expect(selectProvider()).toBeInstanceOf(LocalProvider)
  })

  it('buildOllamaPayload sends system + history + user to the local model', () => {
    const r = req('what is next')
    r.history = [{ role: 'user', text: 'hi' }]
    const p = buildOllamaPayload(r, 'mistral')
    expect(p.model).toBe('mistral')
    expect(p.stream).toBe(false)
    expect(Array.isArray(p.messages)).toBe(true)
    expect(p.messages[p.messages.length - 1]).toEqual({ role: 'user', content: 'what is next' })
    expect(typeof p.system).toBe('string')
  })

  it('chat posts to localhost Ollama and returns text with source ollama', async () => {
    const f = vi.fn(async (..._a: unknown[]) => json({ message: { role: 'assistant', content: 'hi there' } }))
    const p = new OllamaProvider({ fetchImpl: f as never, getModel: () => 'mistral' })
    const r = await p.chat(req())
    expect(f).toHaveBeenCalledTimes(1)
    expect(String(f.mock.calls[0][0])).toBe(`${OLLAMA_BASE}/api/chat`)
    expect(r).toMatchObject({ text: 'hi there', source: 'ollama', unverified: true })
  })

  it('model error from Ollama throws OllamaError', async () => {
    const p = new OllamaProvider({
      fetchImpl: (async () => json({ error: 'model not found' })) as never,
      getModel: () => 'nope',
    })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('non-2xx throws OllamaError', async () => {
    const p = new OllamaProvider({
      fetchImpl: (async () => json({}, 500)) as never,
      getModel: () => 'mistral',
    })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('empty text never returns a blank bubble', async () => {
    const p = new OllamaProvider({
      fetchImpl: (async () => json({ message: { content: '' } })) as never,
      getModel: () => 'mistral',
    })
    await expect(p.chat(req())).rejects.toBeInstanceOf(OllamaError)
  })

  it('listOllamaModels maps /api/tags names', async () => {
    const f = vi.fn(async (..._a: unknown[]) => json({ models: [{ name: 'mistral' }, { name: 'llama3' }] }))
    expect(await listOllamaModels(f as never)).toEqual(['mistral', 'llama3'])
    expect(String(f.mock.calls[0][0])).toBe(`${OLLAMA_BASE}/api/tags`)
  })

  it('chat posts to the configured address, not localhost', async () => {
    useAiSettings.setState({ ollamaBase: 'http://192.168.1.50:11434' })
    const f = vi.fn(async (..._a: unknown[]) => json({ message: { role: 'assistant', content: 'ok' } }))
    const p = new OllamaProvider({ fetchImpl: f as never, getModel: () => 'mistral' })
    await p.chat(req())
    expect(String(f.mock.calls[0][0])).toBe('http://192.168.1.50:11434/api/chat')
  })

  it('listOllamaModels targets the configured address', async () => {
    useAiSettings.setState({ ollamaBase: 'http://192.168.1.50:11434' })
    const f = vi.fn(async (..._a: unknown[]) => json({ models: [{ name: 'mistral' }] }))
    await listOllamaModels(f as never)
    expect(String(f.mock.calls[0][0])).toBe('http://192.168.1.50:11434/api/tags')
  })
})
