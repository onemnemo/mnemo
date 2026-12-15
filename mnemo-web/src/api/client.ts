// Requests use the same origin because the desktop host serves the frontend and the API together.

import { getPageOrigin, ORIGIN_HEADER } from "@/events/origin"

declare global {
  interface Window {
    // Absent in dev because the Vite proxy adds the header instead.
    __MNEMO_TOKEN__?: string
  }
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

/** The host answered 404. */
export const isMissing = (error: unknown): boolean => error instanceof ApiError && error.status === 404

export function jsonBody(body: unknown, method = "POST"): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

/** One retry, but none for a 404. A missing item does not come back on a retry. */
export function retryUnlessMissing(count: number, error: Error): boolean {
  return count < 1 && !isMissing(error)
}

interface ApiErrorBody {
  error?: string
  message?: string
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== "object" || value === null) {
    return false
  }

  const record = value as Record<string, unknown>
  const errorOk = record.error === undefined || typeof record.error === "string"
  const messageOk = record.message === undefined || typeof record.message === "string"
  return errorOk && messageOk
}

async function readErrorBody(response: Response): Promise<ApiErrorBody | undefined> {
  try {
    const data: unknown = await response.json()
    return isApiErrorBody(data) ? data : undefined
  } catch {
    return undefined
  }
}

// The SSE stream shares this token because it cannot go through apiFetch.
export function apiToken(): string | undefined {
  return window.__MNEMO_TOKEN__
}

/** Every request goes through here. It adds the token and names this window as the origin. */
export function apiRequest(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  headers.set(ORIGIN_HEADER, getPageOrigin())

  const token = apiToken()
  if (token) {
    headers.set("Authorization", `Bearer ${token}`)
  }

  return fetch(`/api${path}`, { ...init, headers })
}

async function fail(response: Response): Promise<never> {
  const body = await readErrorBody(response)
  const message =
    body?.message ?? body?.error ?? response.statusText ?? `Request failed with status ${response.status}`
  throw new ApiError(message, response.status, body?.error)
}

/** Like {@link apiFetch}, but returns the successful Response so the caller can read its headers. */
export async function apiFetchResponse(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers)
  headers.set("Accept", "application/json")

  const response = await apiRequest(path, { ...init, headers })
  if (!response.ok) {
    await fail(response)
  }
  return response
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers)
  headers.set("Accept", "application/json")

  const response = await apiRequest(path, { ...init, headers })
  if (!response.ok) {
    await fail(response)
  }

  const data: unknown = await response.json()
  return data as T
}

export async function apiSend(path: string, init?: RequestInit): Promise<void> {
  const response = await apiRequest(path, init)
  if (!response.ok) {
    await fail(response)
  }
}

export async function apiFetchOptional<T>(path: string, init?: RequestInit): Promise<T | null> {
  const headers = new Headers(init?.headers)
  headers.set("Accept", "application/json")

  const response = await apiRequest(path, { ...init, headers })
  if (!response.ok) {
    await fail(response)
  }
  if (response.status === 204) return null

  const data: unknown = await response.json()
  return data as T
}

// A stale content commit answers 409 with the stored version. apiFetch would discard it.
export async function apiFetchExpecting<T>(
  path: string,
  expected: readonly number[],
  init?: RequestInit,
): Promise<{ status: number; data: T }> {
  const headers = new Headers(init?.headers)
  headers.set("Accept", "application/json")

  const response = await apiRequest(path, { ...init, headers })
  if (!response.ok && !expected.includes(response.status)) {
    await fail(response)
  }

  const data: unknown = await response.json()
  return { status: response.status, data: data as T }
}
