import { AppIcon } from "@/components/icon/AppIcon"
import { barButton } from "@/components/shell/pagebar/bar-button"
import { PageBarSlot } from "@/components/shell/pagebar/page-bar-slots"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

import { useOverviewStore } from "../store"

/**
 * Home's actions in the page bar. At rest one quiet Customize. While customizing, Add widget stays
 * quiet and Done is the one solid button that ends it. Reset lives in the widget library.
 *
 * Absent while the board is not ready: Done would have no board to write, and the store refuses to
 * enter edit mode over one anyway.
 */
export function HomeBarActions() {
  const t = useT()
  const boardState = useOverviewStore((state) => state.boardState)
  const isEditMode = useOverviewStore((state) => state.isEditMode)
  const enterEdit = useOverviewStore((state) => state.enterEdit)
  const openLibrary = useOverviewStore((state) => state.openLibrary)
  const done = useOverviewStore((state) => state.done)

  if (boardState !== "ready") return null

  return (
    <PageBarSlot slot="actions">
      {isEditMode ? (
        <span className="flex items-center gap-0.5">
          <button type="button" className={barButton()} onClick={openLibrary}>
            <AppIcon name="plus" size={14} strokeWidth={1.8} />
            {t("Overview", "AddWidget")}
          </button>
          <Button size="sm" className="ml-1 h-[26px] px-2.5" onClick={done}>
            {t("Overview", "Done")}
          </Button>
        </span>
      ) : (
        <button type="button" className={barButton()} onClick={enterEdit}>
          <AppIcon name="layout-grid" size={14} strokeWidth={1.7} />
          {t("Overview", "Customize")}
        </button>
      )}
    </PageBarSlot>
  )
}
