import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import AiSettingsPanel from './AiSettingsPanel'
import { useAiSettings } from '../services/chat/aiSettings'
import { buildRemotePayload } from '../services/chat/remote'
import { buildRequest } from '../services/chat/selfRequest'

const realFetch = globalThis.fetch
beforeEach(() => {
  localStorage.clear()
  useAiSettings.setState({ token: null, optIn: false, backend: 'remote' })
})
afterEach(() => {
  cleanup()
  vi.stubGlobal('fetch', realFetch)
})

describe('AiSettingsPanel', () => {
  it('lists exactly what is sent and defaults to off', () => {
    render(<AiSettingsPanel />)
    expect(screen.getByText(/AI chat \(optional\)/i)).toBeTruthy()
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/your message/i)
    expect(text).toMatch(/last 10/i)
    expect(text).toMatch(/goals/i)
    expect(text).toMatch(/timers/i)
    expect(text).toMatch(/time of day/i)
    expect(screen.queryByRole('checkbox', { name: /use ai chat/i })).toBeNull() // no token yet
  })

  it('pastes a key once, stores only the token, and clears the field', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ token: 'opaque-abc' }) }))
    vi.stubGlobal('fetch', f)
    render(<AiSettingsPanel />)
    const input = screen.getByLabelText(/api key/i) as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.change(input, { target: { value: 'sk-pasted-key-123' } })
    fireEvent.click(screen.getByRole('button', { name: /save key/i }))
    await waitFor(() => expect(useAiSettings.getState().token).toBe('opaque-abc'))
    expect(f).toHaveBeenCalledTimes(1)
    expect(screen.queryByLabelText(/api key/i)).toBeNull()
    const box = screen.getByRole('checkbox', { name: /use ai chat/i }) as HTMLInputElement
    expect(box.checked).toBe(false) // consent is default-off; saving a key must not flip it on
    expect(JSON.stringify(localStorage)).not.toContain('sk-pasted-key-123')
  })

  it('opt-in toggle works once a key is saved', () => {
    useAiSettings.setState({ token: 'opaque-abc', optIn: false })
    render(<AiSettingsPanel />)
    const box = screen.getByRole('checkbox', { name: /use ai chat/i }) as HTMLInputElement
    expect(box.checked).toBe(false)
    fireEvent.click(box)
    expect(useAiSettings.getState().optIn).toBe(true)
  })

  it('preview payload renders the real JSON', () => {
    render(<AiSettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: /preview payload/i }))
    const pre = screen.getByTestId('payload-preview')
    expect(Object.keys(JSON.parse(pre.textContent ?? '{}')).sort()).toEqual(
      Object.keys(buildRemotePayload(buildRequest('your message here'))).sort(),
    )
  })

  it('remove key clears the token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })))
    useAiSettings.setState({ token: 'opaque-abc', optIn: true })
    render(<AiSettingsPanel />)
    fireEvent.click(screen.getByRole('button', { name: /remove key/i }))
    await waitFor(() => expect(useAiSettings.getState().token).toBeNull())
  })

  it('ollama backend shows a proxy secret input, never the computer address', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ models: [] }) }))
    vi.stubGlobal('fetch', f)
    useAiSettings.setState({ backend: 'ollama' })
    render(<AiSettingsPanel />)
    const secret = screen.getByLabelText(/proxy secret/i) as HTMLInputElement
    expect(secret.type).toBe('password')
    expect(screen.queryByLabelText(/ollama address/i)).toBeNull()
    fireEvent.change(secret, { target: { value: '«redacted:ollama-secret»' } })
    expect(useAiSettings.getState().ollamaSecret).toBe('«redacted:ollama-secret»')
    await waitFor(() => expect(f).toHaveBeenCalled())
  })
})
