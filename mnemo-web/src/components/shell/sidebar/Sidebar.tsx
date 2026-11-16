import { useEffect, useRef, useState } from "react"

import { navigate } from "@/app/router"
import type { EdgeRevealSheetProps } from "@/components/shell/sidebar/EdgeReveal"
import { FavouritesSection } from "@/components/shell/sidebar/FavouritesSection"
import { ProfileRow } from "@/components/shell/sidebar/ProfileRow"
import { SidebarBrand } from "@/components/shell/sidebar/SidebarBrand"
import {
  SidebarModes,
  SidebarRow,
  SidebarSearch,
  SidebarSection,
  type SidebarMode,
} from "@/components/shell/sidebar/SidebarParts"
import { useDecksQuery, useAggregateDueQuery } from "@/flashcards/api"
import { sortDecks } from "@/flashcards/library/tree"
import { useT } from "@/i18n/useT"
import { Z_LAYERS } from "@/lib/z-layers"
import { useIdleReady } from "@/lib/useIdleReady"
import { cn } from "@/lib/utils"
import { OverlayScrollArea } from "@/components/ui/overlay-scroll-area"
import { InboxButton } from "@/inbox/InboxButton"
import { useShortcutLabel } from "@/keybinds/store"
import { LibraryTree } from "@/library/LibraryTree"
import { openImport } from "@/library/transfer"
import type { LibraryFilter } from "@/library/types"
import { useCreateNote } from "@/notes/api"
import { usePaletteStore } from "@/stores/palette"
import { useTrashCountQuery } from "@/trash/api"

type Mode = "home" | "notes" | "decks" | "maps"

const MODES: readonly SidebarMode<Mode>[] = [
  { value: "home", label: "Home", icon: "house" },
  { value: "notes", label: "Notes", icon: "notebook-text" },
  { value: "decks", label: "Decks", icon: "square-stack" },
  { value: "maps", label: "Maps", icon: "network" },
]

const FILTER_OF_MODE: Record<Mode, LibraryFilter> = { home: "all", notes: "note", decks: "deck", maps: "map" }

const ROUTE_OF_MODE: Record<Mode, readonly string[]> = {
  home: ["overview"],
  notes: ["notes"],
  decks: ["flashcards", "flashcard-deck", "flashcard-browse", "flashcard-session", "flashcard-test"],
  maps: ["mindmap"],
}

/** The mode a route belongs to. Settings and the rest belong to none, so the mode stays as it was. */
function modeOfRoute(route: string): Mode | null {
  for (const mode of Object.keys(ROUTE_OF_MODE) as Mode[]) if (ROUTE_OF_MODE[mode].includes(route)) return mode
  return null
}

const MODE_ROUTE: Record<Mode, string> = { home: "overview", notes: "notes", decks: "flashcards", maps: "mindmap" }

interface SidebarProps {
  activeRoute: string
  collapsed: boolean
  onToggle: () => void
  /** Collapsed, but drawn as a floating sheet that can slide in over the page. */
  floating?: boolean
  /** Floating only: slid into view. */
  shown?: boolean
  sheetProps?: EdgeRevealSheetProps
  sheetRef?: React.Ref<HTMLElement>
}

/**
 * The one sidebar: find a thing (search), switch what the list shows (modes), and browse the
 * library tree. A mode opens that module's page and filters the tree; Home shows it whole.
 */
export function Sidebar({ activeRoute, collapsed, onToggle, floating = false, shown = false, sheetProps, sheetRef }: SidebarProps) {
  const t = useT()
  const sb = (key: string) => t("Sidebar", key)

  const routeMode = modeOfRoute(activeRoute)
  const [mode, setMode] = useState<Mode>(routeMode ?? "home")
  useEffect(() => {
    if (routeMode) setMode(routeMode)
  }, [routeMode])

  const chooseMode = (next: Mode) => {
    setMode(next)
    navigate(MODE_ROUTE[next])
  }

  const scrollRef = useRef<HTMLDivElement>(null)
  const [hovered, setHovered] = useState(false)
  const searchChord = useShortcutLabel("global.search")
  const togglePalette = usePaletteStore((s) => s.toggle)

  const decks = useDecksQuery()
  const due = useAggregateDueQuery().data?.total ?? 0
  const trash = useTrashCountQuery(useIdleReady()).data?.count ?? 0

  const modes = MODES.map((entry) => ({ ...entry, label: sb(`Mode${entry.label}`) }))
  const sectionLabel = sb({ home: "SectionLibrary", notes: "SectionPages", decks: "SectionDecks", maps: "SectionMaps" }[mode])
  const showStudy = (mode === "home" || mode === "decks") && (decks.data?.length ?? 0) > 0

  // Study opens the deck with the most waiting, which is what the library's own study button does.
  const study = () => {
    const withWork = (decks.data ?? []).filter((deck) => deck.dueCounts.total > 0)
    const target = sortDecks(withWork.length > 0 ? withWork : (decks.data ?? []), "due")[0]
    if (target) navigate("flashcard-session", target.id, "review", due > 0 ? "due" : "all")
  }

  const createNote = useCreateNote()
  const newPage = async () => {
    const created = await createNote.mutateAsync({})
    if (created && typeof created === "object" && "id" in created) navigate("notes", String(created.id))
  }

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
          ? "absolute bottom-2 left-2 overflow-hidden rounded-xl bg-surface-float shadow-[var(--e-pop)] transition-transform duration-[var(--duration-panel)] ease-[var(--ease-out)]"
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
      <div className="flex h-full flex-col px-2 pb-2" style={{ width: "var(--sidebar-w)" }}>
        <SidebarBrand hovered={hovered} onToggle={onToggle} onNewPage={() => void newPage()}>
          <InboxButton />
        </SidebarBrand>
        <SidebarSearch onOpen={togglePalette} label={t("Topbar", "SearchLabel")} chord={searchChord} />
        <SidebarModes value={mode} modes={modes} label={sb("ModesLabel")} onChange={chooseMode} />

        <OverlayScrollArea viewportRef={scrollRef} className="-mx-2 mt-2 min-h-0 flex-1" viewportClassName="px-2">
          {showStudy ? (
            <SidebarRow label={sb("Study")} icon="graduation-cap" count={due > 0 ? due : undefined} onSelect={study} />
          ) : null}

          <FavouritesSection />

          <SidebarSection label={sectionLabel}>
            <LibraryTree filter={FILTER_OF_MODE[mode]} scrollRef={scrollRef} />
          </SidebarSection>
        </OverlayScrollArea>

        <div className="mt-2 flex flex-col gap-px">
          <SidebarRow
            label={sb("Trash")}
            icon="trash-2"
            count={trash > 0 ? trash : undefined}
            current={activeRoute === "settings" && window.location.hash.toLowerCase().startsWith("#/settings/trash")}
            onSelect={() => navigate("settings", "Trash")}
          />
          <SidebarRow label={sb("Import")} icon="download" onSelect={() => openImport(mode)} />
          <ProfileRow />
        </div>
      </div>
    </nav>
  )
}
