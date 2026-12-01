// Shared proxy endpoint constants. Single source of truth so the Claude path
// (remote.ts) and the Ollama path (ollama.ts) target the same Worker without a
// circular import.
export const WORKER_BASE = 'https://saw-proxy.neurospicyass.workers.dev'
export const CHAT_URL = `${WORKER_BASE}/api/llm/chat`
export const KEY_URL = `${WORKER_BASE}/api/llm/key`
export const OLLAMA_CHAT_URL = `${WORKER_BASE}/api/ollama/chat`
export const OLLAMA_MODELS_URL = `${WORKER_BASE}/api/ollama/models`
