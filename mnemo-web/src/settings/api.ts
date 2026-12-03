import { apiFetch, apiSend, jsonBody } from "@/api/client"

import type { AppInfo, SettingValue, SettingsValues } from "./types"

export function fetchSettingValues(): Promise<SettingsValues> {
  return apiFetch<SettingsValues>("/settings/values")
}

/** The JSON type must match how the server registers the key. */
export function putSettingValue(key: string, value: SettingValue): Promise<void> {
  return apiSend(`/settings/values/${encodeURIComponent(key)}`, jsonBody({ value }, "PUT"))
}

export function fetchAppInfo(): Promise<AppInfo> {
  return apiFetch<AppInfo>("/app/info")
}
