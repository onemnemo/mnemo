import { create } from "zustand"

import { queryClient } from "@/app/query-client"
import { onAppEvent } from "@/events/subscribers"
import { EventType, type SyncAppliedEventData } from "@/events/types"
import { useSettingsStore } from "@/settings/store"

import {
  fetchSyncStatus,
  requestGoogleCancel,
  requestGoogleConnect,
  requestGoogleDisconnect,
  requestSyncEnable,
  requestSyncNow,
  requestSyncOff,
  requestSyncPaused,
  requestSyncProbe,
  requestSyncResolve,
  sendSyncNudge,
} from "./api"
import { refreshAppliedChanges } from "./applied"
import type { SyncEnableMode, SyncNudgeReason, SyncResolveRequest, SyncStatus } from "./types"

/** The least time between two nudges, so a burst of focus changes asks the host once. */
export const NUDGE_INTERVAL_MS = 30_000

interface SyncStoreState {
  /** Null until the first status arrives, and for a host without sync. */
  status: SyncStatus | null
  /** A command is in flight; the page disables its buttons rather than queueing a second one. */
  busy: boolean

  /** Takes a pushed status unless a newer one is already held. */
  receive: (status: SyncStatus) => void
  /** Resolves true when the host answered. */
  refresh: () => Promise<boolean>
  connect: () => Promise<void>
  cancelSignIn: () => Promise<void>
  disconnectGoogle: () => Promise<void>
  probe: () => Promise<void>
  /** The passphrase goes straight into the request and is not kept here. */
  enable: (mode: SyncEnableMode, passphrase: string) => Promise<void>
  resolve: (request: SyncResolveRequest) => Promise<void>
  syncNow: () => Promise<void>
  setPaused: (paused: boolean) => Promise<void>
  turnOff: (signOut: boolean) => Promise<void>
}

/**
 * Sync as one object the host owns and this mirrors. Commands reject with the host's error so the
 * surface that sent them can word it; the status they answer with replaces the whole state.
 */
export const useSyncStore = create<SyncStoreState>((set, get) => {
  function accept(status: SyncStatus): void {
    const held = get().status
    if (held && status.revision < held.revision) return
    set({ status })
  }

  async function command(send: () => Promise<SyncStatus>): Promise<void> {
    if (get().busy) return
    set({ busy: true })
    try {
      accept(await send())
    } finally {
      set({ busy: false })
    }
  }

  return {
    status: null,
    busy: false,

    receive: accept,

    refresh: async () => {
      try {
        accept(await fetchSyncStatus())
        return true
      } catch {
        // Keep the last known status. A failed read says nothing about sync itself.
        return false
      }
    },

    connect: () => command(requestGoogleConnect),
    cancelSignIn: () => command(requestGoogleCancel),
    disconnectGoogle: () => command(requestGoogleDisconnect),
    probe: () => command(requestSyncProbe),
    enable: (mode, passphrase) => command(() => requestSyncEnable(mode, passphrase)),
    resolve: (request) => command(() => requestSyncResolve(request)),
    syncNow: () => command(requestSyncNow),
    setPaused: (paused) => command(() => requestSyncPaused(paused)),
    turnOff: (signOut) => command(() => requestSyncOff(signOut)),
  }
})

let lastNudgeAt = Number.NEGATIVE_INFINITY

/**
 * Asks the host for a quick run because the user has come back to the window or the network has.
 * Only from a settled state: a paused, signed out or unset sync has nothing a nudge can start.
 */
export function nudgeSync(reason: SyncNudgeReason, now = Date.now()): boolean {
  const status = useSyncStore.getState().status
  if (!status || status.availability !== "ready" || status.userPaused) return false
  if (status.state !== "idle" && status.state !== "retrying") return false
  if (now - lastNudgeAt < NUDGE_INTERVAL_MS) return false
  lastNudgeAt = now
  void sendSyncNudge(reason).catch(() => {
    // A nudge is a hint; the host's own timers cover a lost one.
  })
  return true
}

export function resetSyncNudgeForTests(): void {
  lastNudgeAt = Number.NEGATIVE_INFINITY
}

/** How often a showing window repeats that it shows. The host forgets a window that stays silent for 90 seconds. */
export const VISIBLE_REPEAT_MS = 30_000

/** Waits between attempts at the first status read. The last one repeats until it lands. */
export const FIRST_READ_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const

/**
 * Starts mirroring the host's sync state, refreshes what each run applied, and nudges the host
 * when the window regains focus or the network comes back.
 *
 * The first read is retried, because the settings page lists Sync only once a status has arrived
 * and a host that was slow to start would otherwise hide it until the next launch.
 */
export function startSyncWatch(): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0

  const readUntilAnswered = async () => {
    if (stopped || useSyncStore.getState().status) return
    if (await useSyncStore.getState().refresh()) return
    if (stopped || useSyncStore.getState().status) return
    const delay = FIRST_READ_DELAYS_MS[Math.min(attempt, FIRST_READ_DELAYS_MS.length - 1)]
    attempt += 1
    clearTimeout(timer)
    timer = setTimeout(() => void readUntilAnswered(), delay)
  }

  const stopStatus = onAppEvent(EventType.SyncStatus, (event) => {
    useSyncStore.getState().receive(event.data as SyncStatus)
  })
  const stopApplied = onAppEvent(EventType.SyncApplied, (event) => {
    refreshAppliedChanges(event.data as SyncAppliedEventData, queryClient, () => useSettingsStore.getState().load())
    // The host is plainly up; a status still missing is worth asking for now.
    if (!useSyncStore.getState().status) {
      attempt = 0
      void readUntilAnswered()
    }
  })

  const windowId = crypto.randomUUID()
  const report = (visibility: "visible" | "hidden") => {
    void sendSyncNudge(visibility, windowId).catch(() => {
      // The host falls back to its slower interval, which still finds every edit.
    })
  }
  const reportVisibility = () => report(document.visibilityState === "visible" ? "visible" : "hidden")
  const repeat = setInterval(() => {
    if (document.visibilityState === "visible") report("visible")
  }, VISIBLE_REPEAT_MS)
  const onFocus = () => void nudgeSync("focus")
  const onVisibility = () => {
    reportVisibility()
    if (document.visibilityState === "visible") nudgeSync("focus")
  }
  const onOnline = () => void nudgeSync("online")
  window.addEventListener("focus", onFocus)
  document.addEventListener("visibilitychange", onVisibility)
  window.addEventListener("online", onOnline)

  reportVisibility()
  void readUntilAnswered()

  return () => {
    stopped = true
    clearTimeout(timer)
    clearInterval(repeat)
    report("hidden")
    stopStatus()
    stopApplied()
    window.removeEventListener("focus", onFocus)
    document.removeEventListener("visibilitychange", onVisibility)
    window.removeEventListener("online", onOnline)
  }
}
