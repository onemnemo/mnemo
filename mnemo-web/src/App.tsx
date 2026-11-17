import { useEffect } from "react"

import { BetaNoticeHost } from "@/app/BetaNoticeHost"
import { reportClientInfo } from "@/app/client-info"
import { installExitConfirm } from "@/app/exit-confirm"
import { checkLegacyInstallWarning } from "@/app/legacy-install-warning"
import { startRoutePrefetch } from "@/app/prefetch"
import { navigateTo } from "@/app/router"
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
import { installNativeDropGuard } from "@/lib/native-drop"
import { installNativeKeyGuard } from "@/lib/native-keys"
import { installContextMenuGuard } from "@/lib/native-menu"
import { OnboardingWizard } from "@/onboarding/OnboardingWizard"
import { announcePendingRestoreOutcome } from "@/settings/restore-outcome"
import { dialog } from "@/stores/dialog"
import { startRecentRecording } from "@/search/recent"
import { usePaletteStore } from "@/stores/palette"
import { toast } from "@/stores/toast"
import { startUpdateWatch } from "@/updates/store"
import { WhatsNewHost } from "@/whats-new/WhatsNewHost"

// Dev-only console handles for exercising the toast/dialog systems by hand
// (window.mnemo.toast.success("hi"), await window.mnemo.dialog.confirm({...})).
if (import.meta.env.DEV) {
  ;(globalThis as unknown as { mnemo?: unknown }).mnemo = { toast, dialog }
}

function App() {
  useTabsSync()

  useTabKeys()

  // At the root rather than in a bar component, because it collects every drag
  // surface in the document, the onboarding screen's included.
  useDragRegions()

  useEffect(() => installContextMenuGuard(), [])

  useEffect(() => installNativeKeyGuard(), [])

  useEffect(() => installNativeDropGuard(), [])

  useEffect(() => installExitConfirm(), [])

  useEffect(() => installUnloadBackstop(), [])

  // Here rather than in the settings page, because the launch check has to run whether
  // or not anyone opens settings, and the download it may start has to keep reporting
  // once they navigate away from it.
  useEffect(() => startUpdateWatch(), [])

  // Runs on every boot; the host answers true at most once ever, so this never repeats
  // the warning once it has been shown.
  useEffect(() => checkLegacyInstallWarning(), [])

  // A restore finishes across a restart, and the window reopens wherever the launch lands.
  useEffect(() => announcePendingRestoreOutcome(), [])

  // So a report of a blank or broken window has an engine and a user agent in the
  // host log to match against.
  useEffect(() => reportClientInfo(), [])

  // Mounted rather than called at import time on purpose: the code the pages need is worth
  // fetching with time the window is not otherwise using, and never at the expense of the
  // paint. Cancelled on unmount, so it cannot outlive the shell that wanted it.
  useEffect(() => startRoutePrefetch(), [])

  // The palette's Recent list is the pages, decks and maps the tabs landed on.
  useEffect(() => startRecentRecording(), [])

  useBrandIconSync()

  useEffect(() => registerKeybindAction("global.search", () => {
    usePaletteStore.getState().toggle()
  }), [])

  useEffect(() => registerKeybindAction("global.commands", () => {
    usePaletteStore.getState().openIn("commands")
  }), [])

  // The quick-actions catalogue is a settings page, not a modal, so this keybind navigates
  // there.
  useEffect(() => registerKeybindAction("global.quick-actions", () => {
    navigateTo("#/settings/keyboard")
  }), [])

  return (
    <>
      <AppShell />
      <CommandPalette />
      <DialogHost />
      <ImageEditorHost />
      <FactEditorOverlay />
      <CardTypeOverlay />
      <ReviewSettingsOverlay />
      <TransferOverlay />
      <LibraryTransferOverlays />
      <OnboardingWizard />
      <BetaNoticeHost />
      <WhatsNewHost />
      {/* Last, so its portal is the topmost thing in the body and a hint is never drawn
          under the overlay whose button raised it. */}
      <TooltipHost />
    </>
  )
}

export default App
