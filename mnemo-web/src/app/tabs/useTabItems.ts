import { useEffect, useMemo, useRef } from "react"

import { useT } from "@/i18n/useT"
import { useLibraryData } from "@/library/api"

import { describeTab, indexLibrary, isDeadRoute, type TabItem, type TabLabels } from "./labels"
import { currentRoute } from "./model"
import { tabs, useTabs } from "./store"

function useTabLabels(): TabLabels {
  const t = useT()
  return useMemo(
    () => ({
      home: t("Sidebar", "ModeHome"),
      notes: t("Sidebar", "ModeNotes"),
      decks: t("Sidebar", "ModeDecks"),
      maps: t("Sidebar", "ModeMaps"),
      browse: t("Flashcards", "BrowseTitle"),
      trash: t("Sidebar", "Trash"),
      untitledNote: t("Notes", "Untitled"),
      untitledMap: t("Mindmap", "UntitledMap"),
      study: t("Sidebar", "Study"),
      studyAll: t("Flashcards", "StudyAll"),
      studyOf: (deck: string) => t("Topbar", "StudyTabFormat", { 0: deck }),
      test: t("Topbar", "TestTab"),
      testOf: (deck: string) => t("Topbar", "TestTabFormat", { 0: deck }),
    }),
    [t],
  )
}

/** The strip's tabs, titled from the library, with saved tabs for deleted pages dropped once. */
export function useTabItems(): { items: TabItem[]; activeKey: string } {
  const labels = useTabLabels()
  const library = useLibraryData()
  const state = useTabs()
  const index = useMemo(() => indexLibrary(library.items), [library.items])

  const pruned = useRef(false)
  const settled = state.ready && !library.loading && !library.failed
  useEffect(() => {
    if (!settled || pruned.current) return
    pruned.current = true
    tabs.prune((route) => !isDeadRoute(route, index))
  }, [settled, index])

  const items = useMemo(
    () => state.tabs.map((tab) => describeTab(tab.key, currentRoute(tab), index, labels)),
    [state.tabs, index, labels],
  )
  return { items, activeKey: state.activeKey }
}
