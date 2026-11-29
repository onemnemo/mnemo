import { useEffect } from "react"

import { apiFetch, apiSend } from "@/api/client"
import { DEFAULT_ACCENT, resolveAccent } from "@/lib/accents"
import { iconKey, lightAccentFill, renderIconFile, type IconFormat } from "@/lib/brand/app-icon"
import { DEFAULT_LOGO, type LogoId } from "@/lib/brand/marks"
import { useSettingValue } from "@/settings/store"
import { ACCENT_SETTING_KEY } from "@/stores/accent"

import { useLogo } from "./useLogo"

interface HostIcon {
  key: string | null
  format: IconFormat | null
}

export function useBrandIconSync(): void {
  const logo = useLogo()
  const accent = resolveAccent(useSettingValue(ACCENT_SETTING_KEY, DEFAULT_ACCENT))

  useEffect(() => requestSync(logo, accent), [logo, accent])
}

// Use module state. StrictMode mounts twice and syncs must not run in parallel.
let queue: Promise<void> = Promise.resolve()
let wanted: { logo: LogoId; accent: string } | null = null
let known: HostIcon | null = null

function requestSync(logo: LogoId, accent: string): void {
  wanted = { logo, accent }
  queue = queue.then(runLatest)
}

async function runLatest(): Promise<void> {
  const target = wanted
  if (!target) return
  wanted = null
  try {
    known ??= await apiFetch<HostIcon>("/app/brand-icon")
    if (!known.format || wanted) return
    known = { ...known, key: await sync(known, known.format, target.logo, target.accent) }
  } catch {
    known = null
  }
}

async function sync(state: HostIcon, format: IconFormat, logo: LogoId, accent: string): Promise<string | null> {
  if (logo === DEFAULT_LOGO) {
    if (state.key !== null) await apiSend("/app/brand-icon", { method: "DELETE" })
    return null
  }

  const key = iconKey(logo, accent)
  if (state.key === key) return key
  const file = await renderIconFile(format, logo, lightAccentFill(accent))
  await apiSend("/app/brand-icon", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key, data: toBase64(file) }),
  })
  return key
}

function toBase64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

export function resetBrandIconSync(): void {
  queue = Promise.resolve()
  wanted = null
  known = null
}
