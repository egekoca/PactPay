// Talks to an app instance the script itself started, keeping each actor's cookie explicit.
export function apiClient(port) {
  return async (method, path, body, cookie) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const raw = await response.text()
    return {
      status: response.status,
      body: raw ? JSON.parse(raw) : {},
      cookie: response.headers.get('set-cookie')?.split(';')[0],
    }
  }
}
