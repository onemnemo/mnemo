import { tPlural } from "@/i18n/plural"
import type { TranslateFn } from "@/i18n/types"

import { InboxKind, isReportedKind, OPEN_UPDATES_ACTION, RESTART_ACTION, type InboxItem } from "./types"

/** What one row shows, worded for the active language. */
export interface InboxRowModel {
  icon: string
  title: string
  detail: string | null
  /** The one quiet button a row may carry. Clicking the row does the same thing. */
  button: { label: string } | null
}

export function describeItem(item: InboxItem, t: TranslateFn): InboxRowModel {
  switch (item.kind) {
    case InboxKind.UpdateReady:
      return {
        icon: "download",
        title: t("Inbox", "TitleUpdateReady", { 0: item.detail ?? "" }),
        detail: t("Inbox", "DetailUpdateReady"),
        button: item.action === RESTART_ACTION ? { label: t("Inbox", "Restart") } : null,
      }
    case InboxKind.UpdateAvailable:
      return {
        icon: "download",
        title: t("Inbox", "TitleUpdateAvailable", { 0: item.detail ?? "" }),
        detail: t("Inbox", "DetailUpdateAvailable"),
        button: item.action === OPEN_UPDATES_ACTION ? { label: t("Inbox", "ViewUpdate") } : null,
      }
    // The host keeps the raw error in its log. A row says what happened in one short line.
    case InboxKind.BackupFailed:
      return { icon: "circle-alert", title: t("Inbox", "TitleBackupFailed"), detail: t("Inbox", "DetailBackupFailed"), button: null }
    case InboxKind.ImportFailed: {
      const failed = Number.parseInt(item.detail ?? "", 10)
      const detail = tPlural(t, "Inbox", "DetailImportFailed", Number.isNaN(failed) ? 1 : failed)
      return { icon: "circle-alert", title: t("Inbox", "TitleImportFailed"), detail, button: null }
    }
    case InboxKind.UpdateFailed: {
      const code = item.detail === "download_failed" ? "Download" : item.detail === "apply_failed" ? "Apply" : "Check"
      return {
        icon: "circle-alert",
        title: t("Inbox", "TitleUpdateFailed"),
        detail: t("Inbox", `DetailUpdateFailed${code}`),
        button: item.action === OPEN_UPDATES_ACTION ? { label: t("Inbox", "ViewUpdate") } : null,
      }
    }
    case InboxKind.SaveLost: {
      const description = item.detail === "conflict" ? "SaveLostConflictDescription" : item.detail === "incomplete" ? "SaveLostIncompleteDescription" : "SaveLostFailedDescription"
      return { icon: "circle-alert", title: t("Inbox", "TitleSaveLost"), detail: t("Notes", description), button: null }
    }
    default:
      if (isReportedKind(item.kind))
        return { icon: "circle-alert", title: item.title, detail: item.detail, button: null }
      return { icon: "info", title: item.title, detail: null, button: null }
  }
}

/** What the sidebar icon shows: a count of unread items that need action, else a dot for a waiting update. */
export interface InboxBadge {
  count: number
  dot: boolean
}

export function badgeOf(unread: readonly InboxItem[]): InboxBadge {
  let count = 0
  let dot = false
  for (const item of unread) {
    if (item.readAt !== null || item.archivedAt !== null) continue
    if (item.kind === InboxKind.UpdateReady || item.kind === InboxKind.UpdateAvailable) dot = true
    else count += 1
  }
  return { count, dot: count === 0 && dot }
}

/** Unread items first and the read ones after, each group keeping the order it came in. */
export function splitByRead(items: readonly InboxItem[]): { unread: InboxItem[]; read: InboxItem[] } {
  return {
    unread: items.filter((item) => item.readAt === null),
    read: items.filter((item) => item.readAt !== null),
  }
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Short relative age: "now", "5m", "3h", "2d", in the units of the active language. */
export function agoLabel(createdAt: number, now: number, t: TranslateFn): string {
  const age = Math.max(0, now - createdAt)
  if (age < MINUTE) return t("Topbar", "AgoNow")
  if (age < HOUR) return t("Inbox", "AgoMinutes", { 0: Math.floor(age / MINUTE) })
  if (age < DAY) return t("Inbox", "AgoHours", { 0: Math.round(age / HOUR) })
  return t("Inbox", "AgoDays", { 0: Math.round(age / DAY) })
}
