import { useEffect } from "react"

import { BetaNoticeHost } from "@/app/BetaNoticeHost"
import { installExitConfirm } from "@/app/exit-confirm"
import { LaunchChecks } from "@/app/LaunchChecks"
import { startRoutePrefetch } from "@/app/prefetch"
import { queryClient } from "@/app/query-client"
import { useTabsSync } from "@/app/tabs/sync"
import { useTabKeys } from "@/app/tabs/useTabKeys"
import { installUnloadBackstop } from "@/app/unload-backstop"
import { useBrandIconSync } from "@/components/brand/useBrandIconSync"
import { AppShell } from "@/components/shell/AppShell"
import { useDragRegions } from "@/components/shell/chrome/useDragRegions"
import { DialogHost } from "@/components/shell/DialogHost"
import { CommandPalette } from "@/components/shell/palette/CommandPalette"
import { ImageEditorHost } from "@/components/ui/image-editor/ImageEditorHost"
import { TooltipHost } from "@/components/ui/tooltip"
import { CardTypeOverlay } from "@/flashcards/cardtypes/CardTypeOverlay"
import { FactEditorOverlay } from "@/flashcards/facts/FactEditorOverlay"
import { ReviewSettingsOverlay } from "@/flashcards/presets/ReviewSettingsOverlay"
import { TransferOverlay } from "@/flashcards/transfer/TransferOverlay"
import { LibraryTransferOverlays } from "@/library/transfer"
import { registerKeybindAction } from "@/keybinds/registry"
import { watchMapChanges } from "@/mindmap/watch-map-changes"
import { installNativeDropGuard } from "@/lib/native-drop"
import { installNativeKeyGuard } from "@/lib/native-keys"
import { installContextMenuGuard } from "@/lib/native-menu"
import { useNeedsFirstRun } from "@/onboarding/first-run"
import { OnboardingWizard } from "@/onboarding/OnboardingWizard"
import { openSettings } from "@/settings/dialog-store"
import { SettingsHost } from "@/settings/components/SettingsHost"
import { dialog } from "@/stores/dialog"
import { startRecentRecording } from "@/search/recent"
import { usePaletteStore } from "@/stores/palette"
import { toast } from "@/stores/toast"
import { startSyncWatch } from "@/sync/store"
import { watchUpdateEvents } from "@/updates/store"
import { WhatsNewHost } from "@/whats-new/WhatsNewHost"

// Dev console handles. Try window.mnemo.toast.success("hi").
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { mnemo?: unknown }).mnemo = { toast, dialog }
}

// Setup covers the app without unmounting it, so Tab would still reach what is underneath.
function ShellBehindSetup() {
  const needsFirstRun = useNeedsFirstRun()
  return (
    <div className="contents" inert={needsFirstRun}>
      <AppShell />
    </div>
  )
}

function App() {
  useTabsSync()

  useTabKeys()

  // Called at the root so it collects every drag area in the document.
  useDragRegions()

  useEffect(() => installContextMenuGuard(), [])

  useEffect(() => installNativeKeyGuard(), [])

  useEffect(() => installNativeDropGuard(), [])

  useEffect(() => installExitConfirm(), [])

  useEffect(() => installUnloadBackstop(), [])

  // Mounted here so the launch check runs even if settings is never opened. The listener subscribes at mount so no status is missed.
  useEffect(() => watchUpdateEvents(), [])

  useEffect(() => watchMapChanges(queryClient), [])

  // What a sync run applied has to reach every open list, and the focus nudge has to run whether or not the sync page is open.
  useEffect(() => startSyncWatch(), [])

  // Started in an effect rather than at import so prefetching never delays the paint.
  useEffect(() => startRoutePrefetch(), [])

  useEffect(() => startRecentRecording(), [])

  useBrandIconSync()

  useEffect(() => registerKeybindAction("global.search", () => {
    usePaletteStore.getState().toggle()
  }), [])

  useEffect(() => registerKeybindAction("global.commands", () => {
    usePaletteStore.getState().openIn("commands")
  }), [])

  useEffect(() => registerKeybindAction("global.settings", () => {
    openSettings()
  }), [])

  useEffect(() => registerKeybindAction("global.quick-actions", () => {
    openSettings("Keyboard")
  }), [])

  return (
    <>
      <LaunchChecks />
      <ShellBehindSetup />
      <CommandPalette />
      <DialogHost />
      <ImageEditorHost />
      <FactEditorOverlay />
      <CardTypeOverlay />
      <SettingsHost />
      <ReviewSettingsOverlay />
      <TransferOverlay />
      <LibraryTransferOverlays />
      <OnboardingWizard />
      <BetaNoticeHost />
      <WhatsNewHost />
      {/* Last so the tooltip portal sits above every overlay. */}
      <TooltipHost />
    </>
  )
}

export default App
