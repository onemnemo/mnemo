import { pluralKey } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import type { TrashEntryDto } from "./types"

// Used only while there is no entry to read the period from.
export const DEFAULT_RETENTION_DAYS = 30

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// Days round up so a fresh row reads its full retention.
export function formatExpiresIn(expiresAt: string, now: number, t: TranslateFn): string {
  const value = new Date(expiresAt).getTime()
  if (Number.isNaN(value)) return ""

  const left = value - now
  if (left < HOUR) return t("Trash", "ExpiresSoon")
  if (left < DAY) return count(t, Math.floor(left / HOUR), "ExpiresHour", "ExpiresHours")
  return count(t, Math.ceil(left / DAY), "ExpiresDay", "ExpiresDays")
}

const SOON_DAYS = 3

// A part day counts as a whole one to match the wording.
export function expiresSoon(expiresAt: string, now: number): boolean {
  const value = new Date(expiresAt).getTime()
  if (Number.isNaN(value)) return false
  return Math.ceil((value - now) / DAY) <= SOON_DAYS
}

// Rounded rather than floored since the server writes the span a few milliseconds short.
export function retentionDays(entry: TrashEntryDto): number {
  const from = new Date(entry.deletedAt).getTime()
  const until = new Date(entry.expiresAt).getTime()
  if (Number.isNaN(from) || Number.isNaN(until)) return 0
  return Math.max(1, Math.round((until - from) / DAY))
}

function count(t: TranslateFn, value: number, singular: string, plural: string): string {
  return t("Trash", pluralKey({ one: singular, many: plural }, value), { 0: value })
}
