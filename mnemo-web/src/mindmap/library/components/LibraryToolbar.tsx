import type { IconName } from "@/components/icon/icon-registry"
import { ModuleHomeToolbar } from "@/components/module-home/ModuleHomeToolbar"
import { useT } from "@/i18n/useT"

import { SORT_MODES, type LibraryView, type SortMode } from "../shelf"
import { useLibraryView } from "../store"
import { SORT_LABEL_KEYS } from "./labels"

const SORT_ICONS: Record<SortMode, IconName> = { recent: "clock", name: "type", nodes: "network" }

const VIEWS: readonly { id: LibraryView; icon: IconName; labelKey: string }[] = [
  { id: "grid", icon: "common/layout-grid", labelKey: "ViewGrid" },
  { id: "list", icon: "list", labelKey: "ViewList" },
]

/** The shared toolbar with the map sort and the grid or list switch. */
export function LibraryToolbar({ label, searchPlaceholder }: { label: string; searchPlaceholder: string }) {
  const t = useT()
  const mm = (key: string, params?: Record<string, string | number>) => t("Mindmap", key, params)

  const search = useLibraryView((state) => state.search)
  const setSearch = useLibraryView((state) => state.setSearch)
  const sort = useLibraryView((state) => state.sort)
  const setSort = useLibraryView((state) => state.setSort)
  const view = useLibraryView((state) => state.view)
  const setView = useLibraryView((state) => state.setView)

  return (
    <ModuleHomeToolbar
      label={label}
      search={{ value: search, onChange: setSearch, placeholder: searchPlaceholder }}
      sort={{
        label: mm("SortLabelFormat", { 0: mm(SORT_LABEL_KEYS[sort]) }),
        options: SORT_MODES.map((mode) => ({ id: mode, icon: SORT_ICONS[mode], label: mm(SORT_LABEL_KEYS[mode]) })),
        value: sort,
        onChange: setSort,
      }}
      view={{
        label: mm("View"),
        options: VIEWS.map((option) => ({ id: option.id, icon: option.icon, label: mm(option.labelKey) })),
        value: view,
        onChange: setView,
      }}
    />
  )
}
