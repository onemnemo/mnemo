export interface AppEvent<T = unknown> {
  type: string
  data: T
}

// Keep in sync with Mnemo.Host's AppEvent producers.
export const EventType = {
  Hello: "hello",
  Toast: "toast",
  Shutdown: "shutdown",
  // The open editor skips its own echo and refetches unless it applied the revision.
  MindmapChanged: "mindmap-changed",
  // Pushed because the window that started a download may not be open.
  UpdateStatus: "update-status",
  // The payload is empty so clients refetch.
  InboxChanged: "inbox-changed",
  /** Sync changed state. The payload is the whole status, see `@/sync/types`. It is not sent as progress. */
  SyncStatus: "sync-status",
  /** A sync run wrote into this library. */
  SyncApplied: "sync-applied",
} as const

/**
 * `kinds` lists every entity kind the run applied. `ids` is left out for a kind with more ids than the host's
 * cap. Anything of that kind may then have changed.
 */
export interface SyncAppliedEventData {
  kinds: string[]
  ids: Record<string, string[]>
}

export interface ToastEventData {
  type: "info" | "success" | "warning" | "action" | "progress"
  title: string
  description?: string | null
  durationMs: number
}

// Large changes omit the write and the mindmap module reads it itself.
export interface MindmapChangedEventData {
  mapId: string
  revision: number
  baseRevision: number
  kind: "created" | "edited" | "renamed" | "deleted"
}

export interface ShutdownEventData {
  // The host closes after this even if the app never answers.
  graceMs: number
}

export type ConnectionStatus = "connecting" | "open" | "closed"
