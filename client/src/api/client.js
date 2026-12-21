const apiBaseUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(message, { status, code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** A rejected token (expired, or replaced after a password change) means the owner must sign in again. */
function notifyIfSessionEnded(token, status, code) {
  if (token && status === 401 && code === 'UNAUTHORIZED') {
    window.dispatchEvent(new Event('medstock:session-ended'));
  }
}

export async function api(path, { token, body, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      ...options,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (networkError) {
    if (networkError?.name === 'AbortError') throw networkError;
    throw new ApiError('Cannot reach the server.', { code: 'NETWORK_ERROR' });
  }
  const payload = await response.json().catch(() => null);
  if (payload === null) {
    throw new ApiError('Unexpected server response.', {
      status: response.status,
      code: 'BAD_RESPONSE',
    });
  }

  if (!response.ok) {
    const code = payload.error?.code;
    notifyIfSessionEnded(token, response.status, code);
    const message = response.status === 404 && code === 'NOT_FOUND'
      ? 'This item is unavailable or you do not have access to it.'
      : payload.error?.message || 'The request could not be completed';
    throw new ApiError(message, {
      status: response.status,
      code,
      details: payload.error?.details,
    });
  }
  return payload;
}

export async function apiBlob(path, { token, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'text/csv');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });
  } catch (networkError) {
    if (networkError?.name === 'AbortError') throw networkError;
    throw new ApiError('Cannot reach the server.', { code: 'NETWORK_ERROR' });
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const code = payload.error?.code;
    notifyIfSessionEnded(token, response.status, code);
    const message = response.status === 404 && code === 'NOT_FOUND'
      ? 'This item is unavailable or you do not have access to it.'
      : payload.error?.message || 'The request could not be completed';
    throw new ApiError(message, {
      status: response.status,
      code,
      details: payload.error?.details,
    });
  }
  return response.blob();
}
