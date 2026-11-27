/** Which items the inbox lists. */
export type InboxView = "all" | "unread" | "archived"

/** Mirrors Mnemo.Host/Inbox/InboxEndpoints.cs InboxItemDto. Times are UTC ISO text. */
export interface InboxItem {
  id: string
  /** What the item is, so it can be worded in the active language. */
  kind: string
  /** The English fallback for an item of a kind this build does not know. */
  title: string
  /** The data the wording needs, such as a version or an error message. */
  detail: string | null
  action: string | null
  actionArg: string | null
  createdAt: string
  readAt: string | null
  archivedAt: string | null
}

/** The kinds the host raises today. */
export const InboxKind = {
  UpdateReady: "update-ready",
  UpdateAvailable: "update-available",
  BackupFailed: "backup-failed",
  ImportFailed: "import-failed",
  UpdateFailed: "update-failed",
  SaveLost: "save-lost",
} as const

/** The kinds the web reports itself. Their title and detail arrive already worded. */
export const REPORTED_KINDS = ["restore-failed", "layout-save-failed", "legacy-install", "error"] as const

export type ReportKind = (typeof REPORTED_KINDS)[number]

export const isReportedKind = (kind: string): kind is ReportKind => REPORTED_KINDS.some((reported) => reported === kind)

export const RESTART_ACTION = "restart"
export const OPEN_UPDATES_ACTION = "open-updates"
