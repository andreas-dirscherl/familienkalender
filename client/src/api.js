export async function api(path, options = {}) {
  const response = await fetch(`/api${path}`, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers },
  })
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('calendar:session-expired'))
    const body = await response.json().catch(() => ({}))
    const error = new Error(body.error || body.message || 'Die Anfrage ist fehlgeschlagen.')
    error.status = response.status
    error.body = body
    throw error
  }
  return response.json()
}

export function post(path, body) {
  return api(path, { method: 'POST', body: JSON.stringify(body) })
}
