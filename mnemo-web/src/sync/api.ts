import { apiFetch, apiSend } from "@/api/client"

import type { SyncEnableMode, SyncNudgeReason, SyncResolveRequest, SyncStatus, SyncVisibility } from "./types"

function post(body?: unknown): RequestInit {
  return body === undefined
    ? { method: "POST" }
    : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
}

export function fetchSyncStatus(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/state")
}

/** Opens the Google sign-in in the browser. Returns at once. The result arrives as a pushed status. */
export function requestGoogleConnect(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/google/connect", post())
}

export function requestGoogleCancel(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/google/cancel", post())
}

export function requestGoogleDisconnect(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/google/disconnect", post())
}

/** Checks Google Drive again if the last check could not tell whether a library is there. */
export function requestSyncProbe(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/probe", post())
}

export function requestSyncEnable(mode: SyncEnableMode, passphrase: string): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/enable", post({ mode, passphrase }))
}

export function requestSyncResolve(request: SyncResolveRequest): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/resolve", post(request))
}

export function requestSyncNow(): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/now", post())
}

export function requestSyncPaused(paused: boolean): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/paused", post({ paused }))
}

export function requestSyncOff(signOut: boolean): Promise<SyncStatus> {
  return apiFetch<SyncStatus>("/sync/off", post({ signOut }))
}

/** `window` identifies the page that reports whether it is visible. The host uses it to tell windows apart. */
export function sendSyncNudge(reason: SyncNudgeReason | SyncVisibility, window?: string): Promise<void> {
  return apiSend("/sync/nudge", post(window ? { reason, window } : { reason }))
}
