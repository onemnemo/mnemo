import { create } from "zustand"

import { navigateTo } from "@/app/router"
import { runShutdown } from "@/app/shutdown"
import { onAppEvent } from "@/events/subscribers"
import { EventType } from "@/events/types"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { toast } from "@/stores/toast"

import {
  fetchUpdateStatus,
  reportUpdateLaunch,
  requestUpdateApply,
  requestUpdateCheck,
  requestUpdateDownload,
  requestUpdateSkip,
  requestUpdateSnooze,
} from "./api"
import type { UpdateStatus } from "./types"

const UPDATES_SETTINGS_ROUTE = "/settings/Updates"

interface UpdateState {
  status: UpdateStatus | null
  // Separate from the stage. The stage describes the updater, not this window.
  busy: boolean

  refresh: () => Promise<void>
  check: (automatic: boolean) => Promise<void>
  download: () => Promise<void>
  apply: () => Promise<void>
  snooze: () => Promise<void>
  skip: () => Promise<void>
  receive: (status: UpdateStatus) => void
}

// Nothing is derived here since only the host can see the feed.
export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: null,
  busy: false,

  // A pushed failure must clear busy to allow a retry.
  receive: (status) => set(status.stage === "Failed" ? { status, busy: false } : { status }),

  refresh: async () => {
    try {
      set({ status: await fetchUpdateStatus() })
    } catch {
      // A blank row would read as no updates so the last status is kept.
    }
  },

  check: async (automatic) => {
    if (get().busy) return
    set({ busy: true })
    try {
      const status = await requestUpdateCheck(automatic)
      set({ status })
      if (automatic) announce(status)
    } catch {
      // An automatic check says nothing since nobody asked.
    } finally {
      set({ busy: false })
    }
  },

  download: async () => {
    if (get().busy) return
    set({ busy: true })
    try {
      set({ status: await requestUpdateDownload() })
    } catch {
    } finally {
      set({ busy: false })
    }
  },

  // Settings writes so they do not take the busy flag and can answer during a check.
  snooze: async () => {
    try {
      set({ status: await requestUpdateSnooze() })
    } catch {
    }
  },

  skip: async () => {
    try {
      set({ status: await requestUpdateSkip() })
    } catch {
    }
  },

  apply: async () => {
    if (get().busy) return
    set({ busy: true })
    try {
      // The host replaces this process moments after the call so flush first.
      await runShutdown()
      await requestUpdateApply()
    } catch {
      set({ busy: false })
    }
    // No finally since clearing busy on success would re-enable the button as the process exits.
  },
}))

// Closing the toast counts as Later.
function announce(status: UpdateStatus): void {
  if (status.stage !== "Available" || !status.availableVersion || !status.shouldPrompt) return

  const t = createTranslate(useI18nStore.getState().bundle)
  const later = () => void useUpdateStore.getState().snooze()

  toast.info(t("Settings", "UpdateAvailableTitle"), {
    description: t("Settings", "UpdateAvailableVersionFormat", { 0: status.availableVersion }),
    durationMs: 0,
    primary: { label: t("Settings", "UpdateNow"), onClick: () => openUpdate(status) },
    secondary: { label: t("Settings", "UpdateToastLater"), onClick: later },
    onDismissed: later,
  })
}

function openUpdate(status: UpdateStatus): void {
  navigateTo(UPDATES_SETTINGS_ROUTE)
  // A portable build has nothing to download into.
  if (status.supportsInAppApply) void useUpdateStore.getState().download()
}

let installedToastId: string | null = null

// Two signals for one update would stack so this goes when the what's new dialog opens.
export function dismissInstalledToast(): void {
  if (installedToastId) toast.dismiss(installedToastId)
  installedToastId = null
}

function announceInstalled(version: string): void {
  const t = createTranslate(useI18nStore.getState().bundle)
  installedToastId = toast.success(t("Settings", "PostUpdateToastTitle"), {
    description: t("Settings", "PostUpdateToastDescriptionFormat", { 0: version }),
  })
}

// Cheap so it runs at mount and misses no event.
export function watchUpdateEvents(): () => void {
  return onAppEvent(EventType.UpdateStatus, (event) => {
    useUpdateStore.getState().receive(event.data as UpdateStatus)
  })
}

// The status read is local so the version shows with no network.
export function runLaunchUpdateCheck(): void {
  void reportUpdateLaunch()
    .then((notice) => {
      if (notice.updatedToVersion) announceInstalled(notice.updatedToVersion)
    })
    .catch(() => {
    })
    .then(() => useUpdateStore.getState().refresh())
    .then(() => useUpdateStore.getState().check(true))
}
