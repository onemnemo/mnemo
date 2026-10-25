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
  /**
   * Sync changed state; payload is the whole status, see `@/sync/types`. Sent on a run starting
   * or ending, a pause, a sign-in result and a command result, never as progress ticks.
   */
  SyncStatus: "sync-status",
  /** A sync run wrote into this library; payload is {@link SyncAppliedEventData}. */
  SyncApplied: "sync-applied",
} as const

/**
 * Payload of a `sync-applied` event, mirrors Mnemo.Host/Sync.
 *
 * `kinds` lists every entity kind the run applied. `ids` holds the applied ids of a kind only
 * while they fit under the host's cap; a kind listed without ids means anything of that kind may
 * have changed.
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
