import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { ModuleHomeToolbar } from "@/components/module-home/ModuleHomeToolbar"
import { useT } from "@/i18n/useT"

import { useLibraryView, type LibraryLayout } from "../store"
import { SORT_MODES, type SortMode } from "../tree"

const SORT_LABEL_KEYS: Record<SortMode, string> = {
  due: "SortDue",
  name: "SortName",
  retention: "SortRetention",
  cards: "SortCards",
}

const SORT_ICONS: Record<SortMode, IconName> = {
  due: "calendar-clock",
  name: "type",
  retention: "target",
  cards: "layers",
}

const LAYOUTS: readonly { id: LibraryLayout; icon: IconName; labelKey: string }[] = [
  { id: "list", icon: "list", labelKey: "ViewList" },
  { id: "grid", icon: "layout-grid", labelKey: "ViewGrid" },
]

/** The shared toolbar with the deck sort, the expand or collapse control and the list or grid switch. */
export function LibraryToolbar({ onToggleAll }: { onToggleAll: () => void }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)

  const search = useLibraryView((s) => s.search)
  const setSearch = useLibraryView((s) => s.setSearch)
  const sort = useLibraryView((s) => s.sort)
  const setSort = useLibraryView((s) => s.setSort)
  const layout = useLibraryView((s) => s.layout)
  const setLayout = useLibraryView((s) => s.setLayout)

  return (
    <ModuleHomeToolbar
      label={fc("AllDecks")}
      search={{ value: search, onChange: setSearch, placeholder: fc("SearchDecks") }}
      filter={
        // Not in the prototype, and kept: a tree of folders you cannot close in one move is worse than the button is loud.
        layout === "list" ? (
          <button
            type="button"
            onClick={onToggleAll}
            title={fc("ExpandCollapseAll")}
            aria-label={fc("ExpandCollapseAll")}
            className="grid size-8 place-items-center rounded-lg text-ink-2 transition-colors hover:bg-frame-hover hover:text-ink"
          >
            <AppIcon name="common/chevrons-up-down" size={14} />
          </button>
        ) : null
      }
      sort={{
        label: fc("SortLabelFormat", { 0: fc(SORT_LABEL_KEYS[sort]) }),
        options: SORT_MODES.map((mode) => ({ id: mode, icon: SORT_ICONS[mode], label: fc(SORT_LABEL_KEYS[mode]) })),
        value: sort,
        onChange: setSort,
      }}
      view={{
        label: fc("ViewLabel"),
        options: LAYOUTS.map((option) => ({ id: option.id, icon: option.icon, label: fc(option.labelKey) })),
        value: layout,
        onChange: setLayout,
      }}
    />
  )
}
