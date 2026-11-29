export type InboxView = "all" | "unread" | "archived"

// Times are UTC ISO text.
export interface InboxItem {
  id: string
  kind: string
  // The English fallback for a kind this build does not recognise.
  title: string
  detail: string | null
  action: string | null
  actionArg: string | null
  createdAt: string
  readAt: string | null
  archivedAt: string | null
}

export const InboxKind = {
  UpdateReady: "update-ready",
  UpdateAvailable: "update-available",
  BackupFailed: "backup-failed",
  ImportFailed: "import-failed",
  UpdateFailed: "update-failed",
  SaveLost: "save-lost",
} as const

// Their title and detail arrive already worded.
export const REPORTED_KINDS = ["restore-failed", "layout-save-failed", "legacy-install", "error"] as const

export type ReportKind = (typeof REPORTED_KINDS)[number]

export const isReportedKind = (kind: string): kind is ReportKind => REPORTED_KINDS.some((reported) => reported === kind)

export const RESTART_ACTION = "restart"
export const OPEN_UPDATES_ACTION = "open-updates"
