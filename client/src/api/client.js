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

export async function api(path, { token, body, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...options,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();

  if (!response.ok) {
    const code = payload.error?.code;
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

  const response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });
  if (!response.ok) {
    const payload = await response.json();
    const code = payload.error?.code;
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
