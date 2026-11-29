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
} as const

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
