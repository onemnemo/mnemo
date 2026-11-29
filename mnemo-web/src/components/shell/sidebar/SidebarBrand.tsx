import { BrandLogo } from "@/components/brand/BrandLogo"
import { TrafficLights } from "@/components/shell/chrome/TrafficLights"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

const ICON_BUTTON =
  "grid size-7 shrink-0 place-items-center rounded-md text-ink-icon transition-[opacity,color,background-color] hover:bg-frame-hover hover:text-ink-2"

export function SidebarBrand({
  hovered,
  docked = false,
  onToggle,
  onNewPage,
  children,
}: {
  hovered: boolean
  docked?: boolean
  onToggle: () => void
  onNewPage: () => void
  children?: React.ReactNode
}) {
  const t = useT()

  return (
    <div className="drag-region flex shrink-0 items-center gap-0.5 pl-1" style={{ height: "var(--topbar-h)" }}>
      {/* The title bar draws the lights instead while the sidebar is folded away. */}
      {docked ? <TrafficLights /> : null}

      {/* Icon only. Pointer events pass through so the titlebar stays draggable. */}
      <BrandLogo variant="icon" width={20} height={17} className="pointer-events-none ml-2 mr-1.5" />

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
