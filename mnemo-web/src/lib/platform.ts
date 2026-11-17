import { MAC_PATTERN } from "@/keybinds/chord"

export type WindowPlatform = "mac" | "windows" | "linux"

const FORCED = /[?&]platform=(mac|windows|linux)\b/

/** The platform the window chrome is drawn for. A dev build can force one with ?platform=. */
export function windowPlatform(): WindowPlatform {
  if (import.meta.env.DEV && typeof location !== "undefined") {
    const forced = FORCED.exec(location.search)
    if (forced) return forced[1] as WindowPlatform
  }
  if (typeof navigator === "undefined") return "windows"
  const hint = `${navigator.platform || ""} ${navigator.userAgent}`
  if (MAC_PATTERN.test(hint)) return "mac"
  if (/Linux|X11|CrOS/.test(hint) && !/Android/.test(hint)) return "linux"
  return "windows"
}
