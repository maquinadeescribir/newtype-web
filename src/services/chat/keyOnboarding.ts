import { useAiSettings } from './aiSettings'
import { KEY_URL } from './remote'

export type KeyResult = { ok: true } | { ok: false; error: string }

/** Sends the key once to the proxy and keeps only the opaque token it returns. */
export async function registerKey(key: string, fetchImpl: typeof fetch = fetch): Promise<KeyResult> {
  const k = key.trim()
  if (!k) return { ok: false, error: 'Enter a key first.' }
  try {
    const res = await fetchImpl(KEY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: k }),
    })
    if (!res.ok) return { ok: false, error: 'Key rejected.' }
    const data = (await res.json()) as { token?: unknown }
    if (typeof data.token !== 'string' || !data.token) return { ok: false, error: 'Unexpected response.' }
    useAiSettings.getState().setToken(data.token)
    useAiSettings.getState().setOptIn(true)
    return { ok: true }
  } catch {
    return { ok: false, error: 'Could not reach the proxy.' }
  }
}

/** Always clears local state, even if the proxy call fails. */
export async function removeKey(fetchImpl: typeof fetch = fetch): Promise<void> {
  const token = useAiSettings.getState().token
  useAiSettings.getState().setToken(null)
  if (!token) return
  try {
    await fetchImpl(KEY_URL, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } })
  } catch {
    /* local state already cleared */
  }
}
