import { apiFetch, apiSend, jsonBody } from "@/api/client"

// The backend maps this lowercase theme id to the name it stores.
export interface AppSettings {
  theme: string
  language: string
}

export function fetchAppSettings(): Promise<AppSettings> {
  return apiFetch<AppSettings>("/settings")
}

function putSetting(path: string, value: string): Promise<void> {
  return apiSend(path, jsonBody({ value }, "PUT"))
}

export function putTheme(theme: string): Promise<void> {
  return putSetting("/settings/theme", theme)
}

export function putLanguage(language: string): Promise<void> {
  return putSetting("/settings/language", language)
}
