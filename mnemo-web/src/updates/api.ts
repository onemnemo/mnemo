import { apiFetch, apiSend } from "@/api/client"

import type { UpdateLaunchNotice, UpdateStatus } from "./types"

export function fetchUpdateStatus(): Promise<UpdateStatus> {
  return apiFetch<UpdateStatus>("/updates/state")
}

// A check the user pressed is never declined so it passes false.
export function requestUpdateCheck(automatic: boolean): Promise<UpdateStatus> {
  return apiFetch<UpdateStatus>("/updates/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ automatic }),
  })
}

// A second call in the same run returns null so a reload cannot repeat a toast.
export function reportUpdateLaunch(): Promise<UpdateLaunchNotice> {
  return apiFetch<UpdateLaunchNotice>("/updates/launch", { method: "POST" })
}

export function requestUpdateSnooze(): Promise<UpdateStatus> {
  return apiFetch<UpdateStatus>("/updates/snooze", { method: "POST" })
}

export function requestUpdateSkip(): Promise<UpdateStatus> {
  return apiFetch<UpdateStatus>("/updates/skip", { method: "POST" })
}

export function requestUpdateDownload(): Promise<UpdateStatus> {
  return apiFetch<UpdateStatus>("/updates/download", { method: "POST" })
}

// The process is replaced soon after this resolves so save first.
export function requestUpdateApply(): Promise<void> {
  return apiSend("/updates/apply", { method: "POST" })
}
