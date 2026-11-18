import type { ButtonHTMLAttributes, ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { PageBarSlot } from "@/components/shell/pagebar/page-bar-slots"
import { Button } from "@/components/ui/button"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { useOverviewStore } from "../store"

function BarAction({ icon, children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: ReactNode }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-[26px] items-center gap-1.5 rounded-[5px] px-[7px] text-[13.5px] text-ink-3 transition-colors",
        "hover:bg-frame-hover hover:text-ink",
        PRESS,
        FOCUS,
        className,
      )}
      style={{ transitionDuration: "var(--duration-fast)" }}
      {...props}
    >
      {icon}
      {children}
    </button>
  )
}

/**
 * Home's actions in the page bar. At rest one quiet Customize. While customizing, Add widget and
 * Reset stay quiet and Done is the one solid button that ends it.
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
  const resetLayout = useOverviewStore((state) => state.resetLayout)
  const done = useOverviewStore((state) => state.done)

  if (boardState !== "ready") return null

  return (
    <PageBarSlot slot="actions">
      {isEditMode ? (
        <span className="flex items-center gap-0.5">
          <BarAction onClick={openLibrary} icon={<AppIcon name="plus" size={14} strokeWidth={1.8} />}>
            {t("Overview", "AddWidget")}
          </BarAction>
          <BarAction onClick={resetLayout}>{t("Overview", "ResetLayout")}</BarAction>
          <Button size="sm" className="ml-1 h-[26px] px-2.5" onClick={done}>
            {t("Overview", "Done")}
          </Button>
        </span>
      ) : (
        <BarAction onClick={enterEdit} icon={<AppIcon name="layout-grid" size={14} strokeWidth={1.7} />}>
          {t("Overview", "Customize")}
        </BarAction>
      )}
    </PageBarSlot>
  )
}
