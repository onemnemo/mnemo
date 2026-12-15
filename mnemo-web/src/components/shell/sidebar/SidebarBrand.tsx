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
  newMenu,
  children,
}: {
  hovered: boolean
  docked?: boolean
  onToggle: () => void
  newMenu?: (className: string) => React.ReactNode
  children?: React.ReactNode
}) {
  const t = useT()

  return (
    <div className="drag-region flex shrink-0 items-center gap-0.5 pl-1" style={{ height: "var(--topbar-h)" }}>
      {/* The title bar draws the lights instead while the sidebar is folded away. */}
      {docked ? <TrafficLights /> : null}

      <BrandLogo width={20} height={16} className="pointer-events-none ml-1 mr-1.5" />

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

      {newMenu?.(ICON_BUTTON)}
    </div>
  )
}
