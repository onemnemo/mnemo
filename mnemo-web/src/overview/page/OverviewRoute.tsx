import { useEffect } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useI18nStore } from "@/i18n/store"
import { createTranslate } from "@/i18n/translate"
import { useT } from "@/i18n/useT"
import { isModalOpen } from "@/lib/modal"
import { usePublishTrail } from "@/nav/trail"
import { errorText, reportError } from "@/stores/report-error"

import { useOverviewBoard, useSaveOverviewLayout } from "../api"
import { WidgetBoard } from "../board/WidgetBoard"
import { HomeBarActions } from "../header/HomeBarActions"
import { WidgetSettingsWindow } from "../config/WidgetSettingsWindow"
import { OverviewHeader } from "../header/OverviewHeader"
import { WidgetLibraryPanel } from "../library/WidgetLibraryPanel"
import { useFocusAddedTile } from "../library/useFocusAddedTile"
import { removeWithUndo } from "../removal"
import { useOverviewStore } from "../store"
import { lookupManifest } from "../widgets/registry"

export function OverviewRoute() {
  const t = useT()
  usePublishTrail([{ label: t("Sidebar", "ModeHome"), icon: "house" }])
  const { board, settledAt, retry, publish } = useOverviewBoard()
  const { mutate: saveLayout } = useSaveOverviewLayout()

  const boardState = useOverviewStore((state) => state.boardState)
  const isEditMode = useOverviewStore((state) => state.isEditMode)
  const widgets = useOverviewStore((state) => state.draft)
  const resizeWidget = useOverviewStore((state) => state.resizeWidget)
  const openSettings = useOverviewStore((state) => state.openSettings)
  const openLibrary = useOverviewStore((state) => state.openLibrary)

  useFocusAddedTile()

  // mutate is referentially stable so the sink configured here stays valid for the life of the page.
  useEffect(() => {
    useOverviewStore.getState().configure({
      manifest: lookupManifest,
      save: (layout, sessionId) => {
        // Publish before the request. A stale load answer then cannot show an empty board over it.
        publish(layout)
        saveLayout(layout, {
          onError: (error) => {
            // Failures from a visit that has ended would show on the current page.
            if (useOverviewStore.getState().sessionId !== sessionId) return
            console.error("[overview] the board could not be saved", error)
            // Read the bundle fresh because this sink is built once. A captured `t` would go stale.
            const translate = createTranslate(useI18nStore.getState().bundle)
            reportError("layout-save-failed", translate("Overview", "LayoutSaveFailed"), { detail: errorText(error) })
          },
        })
      },
    })
  }, [saveLayout, publish])

  const kind = board.kind
  const layout = board.kind === "loaded" ? board.layout : null

  useEffect(() => {
    const store = useOverviewStore.getState()
    switch (kind) {
      case "loading":
        return
      case "loaded":
        if (layout !== null) store.layoutLoaded(layout)
        return
      case "empty":
        store.layoutMissing()
        return
      case "error":
        // Only a board never read becomes the error state. A failed refetch keeps the board on screen.
        if (store.boardState === "loading") store.layoutFailed()
        return
    }
    // settledAt moves on every settled fetch so an identical retry failure still counts.
  }, [kind, layout, settledAt])

  useEffect(() => () => useOverviewStore.getState().leaveOverview(), [])

  // Escape closes the settings dialog first and then works outward through the drag, the library and the edit session.
  useEffect(() => {
    if (!isEditMode) return

    function onKeyDown(event: KeyboardEvent) {
      // A menu that closed on this press has already marked it as handled.
      if (event.key !== "Escape" || event.defaultPrevented) return
      // The settings dialog handles this press itself.
      if (isModalOpen()) return

      const store = useOverviewStore.getState()
      if (store.dragged !== null) store.cancelDrag()
      else if (store.isLibraryOpen) store.closeLibrary()
      else store.cancelEdit()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [isEditMode])

  function onRetry() {
    useOverviewStore.getState().retryLoad()
    retry()
  }

  return (
    <div className="min-h-full bg-canvas">
      <div className="mx-auto flex max-w-[1136px] flex-col px-12 pb-[120px] pt-16">
        <HomeBarActions />
        <OverviewHeader />

        {boardState === "loading" ? (
          <p className="py-16 text-center text-[13px] text-ink-3">{t("Overview", "Loading")}</p>
        ) : boardState === "error" ? (
          <div className="mx-auto flex max-w-[360px] flex-col items-center gap-3 py-16 text-center">
            <div className="grid size-14 place-items-center rounded-lg bg-frame text-ink-icon">
              <AppIcon name="triangle-alert" size={22} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-[14px] font-medium text-ink">{t("Overview", "LayoutLoadFailed")}</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-3">{t("Overview", "LayoutLoadFailedHint")}</p>
            </div>
            <Button variant="outline" className="mt-1" onClick={onRetry}>
              {t("Overview", "Retry")}
            </Button>
          </div>
        ) : widgets.length === 0 && !isEditMode ? (
          // A new profile starts here, and so does a board with every tile removed. Edit mode keeps the drop grid.
          <div className="flex flex-col items-center justify-center gap-4 py-24">
            <div className="grid size-14 place-items-center rounded-lg bg-frame text-ink-2">
              <AppIcon name="layout-grid" size={26} strokeWidth={1.5} />
            </div>
            <div className="text-center">
              <p className="text-[16px] font-semibold text-ink">{t("Overview", "DashboardEmpty")}</p>
              <p className="mt-1 text-[13.5px] text-ink-2">{t("Overview", "DashboardEmptyHint")}</p>
            </div>
            <Button onClick={openLibrary} icon={<AppIcon name="plus" size={14} strokeWidth={2} />}>
              {t("Overview", "AddFirstWidget")}
            </Button>
          </div>
        ) : (
          <WidgetBoard
            widgets={widgets}
            isEditMode={isEditMode}
            onRemove={(instanceId) => removeWithUndo(t, instanceId)}
            onResize={resizeWidget}
            onConfigure={openSettings}
            onAdd={openLibrary}
          />
        )}

        <WidgetLibraryPanel />

        <WidgetSettingsWindow />
      </div>
    </div>
  )
}
