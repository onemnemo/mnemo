import { useEffect, useMemo, useRef, useState } from "react"

import { navigate } from "@/app/router"
import type { EdgeRevealSheetProps } from "@/components/shell/sidebar/useEdgeReveal"
import { FavouritesSection } from "@/components/shell/sidebar/FavouritesSection"
import { SidebarBrand } from "@/components/shell/sidebar/SidebarBrand"
import { SidebarFoot } from "@/components/shell/sidebar/SidebarFoot"
import { SidebarNewMenu } from "@/components/shell/sidebar/SidebarNewMenu"
import {
  SidebarModes,
  SidebarRow,
  SidebarSearch,
  SidebarSection,
  SidebarDropdown,
} from "@/components/shell/sidebar/SidebarParts"
import { useT } from "@/i18n/useT"
import { Z_LAYERS } from "@/lib/z-layers"
import { cn } from "@/lib/utils"
import { OverlayScrollArea } from "@/components/ui/overlay-scroll-area"
import { InboxButton } from "@/inbox/InboxButton"
import { useShortcutChord } from "@/keybinds/store"
import { LibraryTree } from "@/library/LibraryTree"
import { filterKinds } from "@/library/types"
import { SidebarSettings } from "./SidebarSettings"
import { COMPACT_LABELS, MODES, navigation, NAVIGATION_KEY, readNavigation, type Mode, type Preferences } from "./navigation"
import { usePaletteStore } from "@/stores/palette"

// Routes outside every mode leave the chosen mode in place.
const modeOfRoute = (route: string): Mode | null => MODES.find((entry) => entry.routes.includes(route))?.value ?? null

interface SidebarProps {
  activeRoute: string
  collapsed: boolean
  onToggle: () => void
  floating?: boolean
  shown?: boolean
  sheetProps?: EdgeRevealSheetProps
  sheetRef?: React.Ref<HTMLElement>
}

export function Sidebar({ activeRoute, collapsed, onToggle, floating = false, shown = false, sheetProps, sheetRef }: SidebarProps) {
  const t = useT()
  const sb = (key: string) => t("Sidebar", key)

  const routeMode = modeOfRoute(activeRoute)
  const [mode, setMode] = useState<Mode>(routeMode ?? "home")
  const [settings, setSettings] = useState(readNavigation)
  const allChosen = useRef(false)
  useEffect(() => {
    if (routeMode && !allChosen.current) setMode(routeMode)
  }, [routeMode])

  const changeSettings = (next: Preferences) => {
    setSettings(next)
    try {
      localStorage.setItem(NAVIGATION_KEY, JSON.stringify(next))
    } catch {
      // Keep the session choice when storage is disabled.
    }
  }

  const chooseMode = (next: Mode) => {
    allChosen.current = next === "home"
    setMode(next)
    const entry = MODES.find(({ value }) => value === next)
    if (entry) navigate(entry.routes[0])
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const searchChord = useShortcutChord("global.search")
  const togglePalette = usePaletteStore((s) => s.toggle)

  const { entries, active, filter } = useMemo(() => navigation(mode, settings.hidden), [mode, settings.hidden])
  const compact = settings.layout === "compact"
  const modes = entries.map((entry) => ({
    ...entry,
    label: sb(compact ? COMPACT_LABELS[entry.value] : entry.label),
    route: entry.routes[0],
  }))
  const sectionLabel = sb(active.section)
  const single = entries.length === 2
  const list = settings.layout === "list" && !single

  const hidden = floating ? !shown : collapsed

  return (
    <nav
      ref={sheetRef}
      aria-label={sb("Label")}
      {...sheetProps}
      onPointerEnter={() => {
        setHovered(true)
        sheetProps?.onPointerEnter()
      }}
      onPointerLeave={() => {
        setHovered(false)
        sheetProps?.onPointerLeave()
      }}
      aria-hidden={hidden || undefined}
      inert={hidden || undefined}
      data-floating={floating || undefined}
      className={cn(
        floating
          ? "absolute bottom-2 left-2 overflow-hidden rounded-pop bg-surface-float shadow-[var(--e-pop)] transition-transform duration-[var(--duration-panel)] ease-[var(--ease-out)]"
          : "shrink-0 overflow-hidden bg-frame transition-[width] ease-[var(--ease-out)]",
        floating && !shown && "-translate-x-[112%] duration-[var(--duration-normal)]",
      )}
      style={
        floating
          ? { width: "var(--sidebar-w)", top: "calc(var(--topbar-h) + 6px)", zIndex: Z_LAYERS.sidebarSheet }
          : {
              width: collapsed ? 0 : "var(--sidebar-w)",
              transitionDuration: collapsed ? "var(--duration-normal)" : "var(--duration-panel)",
            }
      }
    >
      <div ref={areaRef} className="flex h-full flex-col px-2.5 pb-2" style={{ width: "var(--sidebar-w)" }}>
        <SidebarBrand
          hovered={hovered}
          docked={!collapsed}
          onToggle={onToggle}
          newMenu={(className) => <SidebarNewMenu mode={active.value} hidden={settings.hidden} className={className} />}
        >
          <InboxButton />
        </SidebarBrand>
        <SidebarSearch onOpen={togglePalette} label={t("Topbar", "SearchLabel")} chord={searchChord} />
        <div className="group/view relative mt-0.5">
          {list ? (
            <span className="flex h-8 items-center px-2 text-[12px] font-medium text-ink-3">{sb("Modules")}</span>
          ) : single ? (
            <SidebarRow
              label={sb(active.label)}
              icon={active.icon}
              current={routeMode === active.value}
              route={active.routes[0]}
              onSelect={() => chooseMode(active.value)}
            />
          ) : compact ? (
            <SidebarModes compact value={active.value} modes={modes} label={sb("ModesLabel")} onChange={chooseMode} />
          ) : (
            <SidebarDropdown value={active.value} modes={modes} label={sb("ModesLabel")} onChange={chooseMode} />
          )}
          <SidebarSettings settings={settings} onChange={changeSettings} />
        </div>

        <OverlayScrollArea viewportRef={scrollRef} className="-mx-2.5 mt-1 min-h-0 flex-1" viewportClassName="px-2.5">
          {list && <SidebarModes value={active.value} modes={modes} label={sb("ModesLabel")} onChange={chooseMode} />}
          {single && (
            <SidebarRow
              label={sb("ModeHome")}
              icon="house"
              current={routeMode === "home"}
              route="overview"
              onSelect={() => chooseMode("home")}
            />
          )}
          {filterKinds(filter).some((kind) => kind === "note" || kind === "map") && <FavouritesSection kinds={filterKinds(filter)} />}

          <SidebarSection label={sectionLabel}>
            <LibraryTree filter={filter} scrollRef={scrollRef} fileAreaRef={areaRef} />
          </SidebarSection>
        </OverlayScrollArea>

        <SidebarFoot mode={active.value} />
      </div>
    </nav>
  )
}
