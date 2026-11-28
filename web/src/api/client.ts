import type { ApiErrorBody } from './types'

declare global {
  interface Window {
    __BOVIID_CONFIG__?: { REACT_APP_API_URL?: string }
  }
}

const configuredApiBase =
  typeof window !== 'undefined' ? window.__BOVIID_CONFIG__?.REACT_APP_API_URL?.replace(/\/+$/, '') : ''

export const API_BASE = configuredApiBase ? `${configuredApiBase}/v1` : '/api/v1'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: Record<string, string>,
  ) {
    super(message)
  }
}

type Query = Record<string, string | number | boolean | null | undefined>

function qs(q?: Query): string {
  if (!q) return ''
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q))
    if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v))
  const s = p.toString()
  return s ? `?${s}` : ''
}

let onUnauthorized: (() => void) | null = null
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn)

async function request<T>(
  method: string,
  path: string,
  opts: { query?: Query; body?: unknown; form?: FormData } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetch(API_BASE + path + qs(opts.query), {
      method,
      // include: in local Docker the API is on another port (:8080), see CORS_ALLOWED_ORIGINS.
      credentials: 'include',
      headers: opts.form
        ? undefined
        : opts.body !== undefined
          ? { 'Content-Type': 'application/json' }
          : undefined,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
    })
  } catch {
    throw new ApiError(0, 'network', 'Нет связи с сервером. Проверьте подключение и повторите.')
  }
  const text = await res.text()
  const data = text ? (JSON.parse(text) as unknown) : null
  if (!res.ok) {
    const e = (data ?? {}) as Partial<ApiErrorBody>
    if (res.status === 401 && path !== '/auth/login' && path !== '/auth/me') onUnauthorized?.()
    throw new ApiError(
      res.status,
      e.code ?? 'error',
      e.message ?? 'Сервер не ответил. Повторите попытку.',
      e.details,
    )
  }
  return data as T
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body: body ?? {} }),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, { body }),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, { form }),
}
