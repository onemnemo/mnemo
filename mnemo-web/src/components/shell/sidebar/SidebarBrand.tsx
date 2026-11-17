import { BrandLogo } from "@/components/brand/BrandLogo"
import { TrafficLights } from "@/components/shell/chrome/WindowControls"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

const ICON_BUTTON =
  "grid size-7 shrink-0 place-items-center rounded-md text-ink-icon transition-[opacity,color,background-color] hover:bg-frame-hover hover:text-ink-2"

/**
 * The sidebar's top row, at topbar height so the mark and the breadcrumb share a baseline.
 *
 * A drag surface like the topbar. The collapse toggle appears only on hover so the row keeps
 * reading as a place to take hold of the window. The icons to the right are the row's actions.
 */
export function SidebarBrand({
  hovered,
  docked = false,
  onToggle,
  onNewPage,
  children,
}: {
  hovered: boolean
  /** Docked beside the page, so the window's own corner is in this row. */
  docked?: boolean
  onToggle: () => void
  onNewPage: () => void
  /** Actions that sit between the spacer and the new page icon. */
  children?: React.ReactNode
}) {
  const t = useT()

  return (
    <div className="drag-region flex shrink-0 items-center gap-0.5 pl-1" style={{ height: "var(--topbar-h)" }}>
      {/* macOS only. The title bar draws them instead while the sidebar is folded away. */}
      {docked ? <TrafficLights /> : null}

      {/* The mark is not a control, and swallowing the press would leave a hole in the titlebar
          you cannot grab the window by. The mark alone, because the wordmark crowds the icons.
          Sizes are the mark's own aspect ratio (60x50). */}
      <BrandLogo variant="icon" width={24} height={20} className="pointer-events-none ml-1.5 mr-1" />

      <button
        type="button"
        onClick={onToggle}
        aria-label={t("Sidebar", "CollapseSidebar")}
        className={cn(ICON_BUTTON, hovered ? "opacity-100" : "opacity-0 focus-visible:opacity-100")}
        style={{ transitionDuration: "var(--duration-normal)" }}
      >
        <AppIcon name="common/layout-sidebar" size={16} />
      </button>

      <span className="flex-1" />

      {children}

      <button
        type="button"
        onClick={onNewPage}
        aria-label={t("Sidebar", "NewPage")}
        title={t("Sidebar", "NewPage")}
        className={ICON_BUTTON}
        style={{ transitionDuration: "var(--duration-fast)" }}
      >
        <AppIcon name="notes/compose" size={16} />
      </button>
    </div>
  )
}
