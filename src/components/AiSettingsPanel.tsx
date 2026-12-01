import { useEffect, useState } from 'react'
import { useAppStore } from '../store/useAppStore'
import { useAiSettings } from '../services/chat/aiSettings'
import { registerKey, removeKey } from '../services/chat/keyOnboarding'
import { buildRemotePayload } from '../services/chat/remote'
import { listOllamaModels } from '../services/chat/ollama'
import { buildRequest } from '../services/chat/selfRequest'

export default function AiSettingsPanel() {
  const setActivePanel = useAppStore((s) => s.setActivePanel)
  const token = useAiSettings((s) => s.token)
  const optIn = useAiSettings((s) => s.optIn)
  const setOptIn = useAiSettings((s) => s.setOptIn)
  const backend = useAiSettings((s) => s.backend)
  const setBackend = useAiSettings((s) => s.setBackend)
  const ollamaModel = useAiSettings((s) => s.ollamaModel)
  const setOllamaModel = useAiSettings((s) => s.setOllamaModel)
  const ollamaSecret = useAiSettings((s) => s.ollamaSecret)
  const setOllamaSecret = useAiSettings((s) => s.setOllamaSecret)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<string | null>(null)
  const [models, setModels] = useState<string[]>([])
  const [ollamaStatus, setOllamaStatus] = useState('')

  async function save() {
    setBusy(true)
    setError('')
    const r = await registerKey(key)
    setBusy(false)
    setKey('')
    if (!r.ok) setError(r.error)
  }

  function showPreview() {
    setPreview(JSON.stringify(buildRemotePayload(buildRequest('<your message here>')), null, 2))
  }

  async function refreshModels() {
    setOllamaStatus('')
    try {
      const list = await listOllamaModels()
      setModels(list)
      if (list.length && !ollamaModel) setOllamaModel(list[0])
    } catch {
      setOllamaStatus('Could not reach Ollama through the proxy. Check the secret and that Ollama is running.')
    }
  }

  useEffect(() => {
    if (backend === 'ollama') void refreshModels()
  }, [backend])

  return (
    <>
      <div className="overlay" onClick={() => setActivePanel(null)} />
      <div className="com-panel">
        <div className="com-panel-head">
          <div className="com-panel-title">AI chat (optional)</div>
          <button className="icon-btn com-close" onClick={() => setActivePanel(null)} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="com-panel-body">
          <div className="com-sub">
            The chat works without this. Local commands never leave this device. Turn this on only if you want an AI to answer
            what the local commands cannot.
          </div>

          <div className="com-sub">AI provider:</div>
          <div role="radiogroup" aria-label="AI provider">
            <label>
              <input type="radio" name="ai-backend" checked={backend === 'remote'} onChange={() => setBackend('remote')} />{' '}
              Claude (cloud)
            </label>
            <label>
              <input type="radio" name="ai-backend" checked={backend === 'ollama'} onChange={() => setBackend('ollama')} />{' '}
              Ollama (your computer)
            </label>
          </div>

          {backend === 'remote' && (
            <>
              <div className="com-sub">If on, each AI reply sends exactly this:</div>
              <ul>
                <li>your message</li>
                <li>the last 10 turns of this chat</li>
                <li>a short summary of who/where you are: current goals, running timers, time of day</li>
              </ul>
              <div className="com-sub">
                Not sent: activity log, food, weight, body scan, trust graph. Your key is stored on the proxy server, never in this
                browser. This browser keeps only a random token.
              </div>

              {!token ? (
                <div>
                  <label htmlFor="ai-key">API key</label>
                  <input id="ai-key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />
                  <button className="btn btn-sm" disabled={busy || !key.trim()} onClick={save}>
                    Save key
                  </button>
                  <div className="com-sub">
                    Saving a key stores it on the proxy server. It won&apos;t switch AI chat on — tick &ldquo;Use AI chat&rdquo; after saving to
                    enable AI replies.
                  </div>
                  {error && <div role="alert">{error}</div>}
                </div>
              ) : (
                <div>
                  <label>
                    <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Use AI chat
                  </label>
                  <button className="btn btn-ghost btn-sm" onClick={() => void removeKey()}>
                    Remove key
                  </button>
                </div>
              )}

              <button className="btn btn-ghost btn-sm" onClick={showPreview}>
                Preview payload
              </button>
              {preview && (
                <pre data-testid="payload-preview" style={{ whiteSpace: 'pre-wrap', fontSize: 11 }}>
                  {preview}
                </pre>
              )}
            </>
          )}

          {backend === 'ollama' && (
            <>
              <div className="com-sub">
                Runs free on your own computer via Ollama, reached through the proxy so it works like Claude. Enter the
                shared secret the proxy gives you — never the computer's address — then pull a model first (e.g. `ollama
                run mistral`).
              </div>

              <label htmlFor="ollama-secret">Proxy secret</label>
              <input
                id="ollama-secret"
                type="password"
                autoComplete="off"
                placeholder="Opaque secret from the proxy"
                value={ollamaSecret}
                onChange={(e) => setOllamaSecret(e.target.value)}
              />

              <label htmlFor="ollama-model">Model</label>
              <select id="ollama-model" value={ollamaModel} onChange={(e) => setOllamaModel(e.target.value)}>
                {ollamaModel && !models.includes(ollamaModel) && <option value={ollamaModel}>{ollamaModel}</option>}
                {models.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button className="btn btn-ghost btn-sm" onClick={() => void refreshModels()}>
                Refresh models
              </button>
              {ollamaStatus && <div role="alert">{ollamaStatus}</div>}

              <label>
                <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} /> Use AI chat
              </label>
            </>
          )}
        </div>
      </div>
    </>
  )
}
