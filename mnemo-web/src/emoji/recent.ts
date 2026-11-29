// A missing list only hides the Recent row so a refused store still works.

const STORAGE_KEY = "mnemo.emoji.recent"

export const RECENT_LIMIT = 24

export function readRecentEmoji(): readonly string[] {
  let raw: string | null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    return []
  }

  if (!raw) return []

  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    return parsed.filter((value): value is string => typeof value === "string" && value.length > 0).slice(0, RECENT_LIMIT)
  } catch {
    return []
  }
}

export function rememberEmoji(char: string): readonly string[] {
  const next = [char, ...readRecentEmoji().filter((value) => value !== char)].slice(0, RECENT_LIMIT)

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // The pick is still returned when the store refuses.
  }

  return next
}
