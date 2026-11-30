import { useEffect, useMemo, useRef, useState, type ComponentType } from "react"

import { IconButton } from "@/components/ui/icon-button"
import { Modal } from "@/components/ui/modal"
import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"
import { DEFAULT_SETTINGS_PAGE, useSettingsDialog } from "@/settings/dialog-store"
import { visibleCategories } from "@/settings/schema"
import { searchCategories, searchSettings } from "@/settings/search"
import { useSettingsStore, useSettingValue } from "@/settings/store"
import type { SettingsPageId } from "@/settings/types"
import { syncAvailable as isSyncAvailable, syncTurnedOn } from "@/sync/presentation"
import { useSyncStore } from "@/sync/store"

import { SelectControl } from "./controls/SelectControl"
import { ModuleHead, SettingsPageShell } from "./kit"
import { KeyboardPage } from "./pages/KeyboardPage"
import { ProofingPage } from "./pages/ProofingPage"
import { StorageDataPage } from "./pages/StorageDataPage"
import { SyncPage } from "./pages/SyncPage"
import { SettingsGroupView } from "./SettingsGroupView"
import { SettingsNav } from "./SettingsNav"
import { SettingsSearchResults } from "./SettingsSearchResults"

const CATEGORY_PAGES: Record<SettingsPageId, ComponentType> = {
  keyboard: KeyboardPage,
  proofing: ProofingPage,
  storage: StorageDataPage,
  sync: SyncPage,
}

const ESCAPE_OWNER_SELECTOR = "[data-keybind-recording],[data-escape-reverts]:focus"

function escapeHandledInside(): boolean {
  return document.querySelector(ESCAPE_OWNER_SELECTOR) !== null
}

export function SettingsDialog() {
  const t = useT()
  const load = useSettingsStore((s) => s.load)
  const loaded = useSettingsStore((s) => s.loaded)
  const page = useSettingsDialog((s) => s.page)
  const setPage = useSettingsDialog((s) => s.setPage)
  const close = useSettingsDialog((s) => s.close)

  useEffect(() => {
    void load()
  }, [load])

  const developerGateUnlocked = useSettingValue("App.DeveloperModeGateUnlocked", false)
  const developerMode = useSettingValue("App.DeveloperMode", false)
  const syncAvailable = useSyncStore((state) => isSyncAvailable(state.status))
  const syncOn = useSyncStore((state) => syncTurnedOn(state.status))
  const context = useMemo(
    () => ({ developerGateUnlocked, developerMode, syncAvailable, syncOn }),
    [developerGateUnlocked, developerMode, syncAvailable, syncOn],
  )

  const categories = visibleCategories(context)
  const wanted = page.toLowerCase()
  // A hidden page falls back rather than blanking the dialog.
  const selected =
    categories.find((c) => c.id.toLowerCase() === wanted) ??
    categories.find((c) => c.id === DEFAULT_SETTINGS_PAGE) ??
    categories[0]

  const [query, setQuery] = useState("")
  const matches = useMemo(() => searchSettings(query, t, context), [query, t, context])
  const pageHits = useMemo(() => searchCategories(query, t, context), [query, t, context])
  const searching = query.trim().length > 0

  const body = useRef<HTMLDivElement>(null)
  const shown = searching ? "search" : (selected?.id ?? "")
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [shown])

  function selectCategory(id: string) {
    setQuery("")
    setPage(id)
  }

  function submitQuery() {
    const first = pageHits[0]
    if (first) selectCategory(first.id)
  }

  const title = selected ? t("Settings", selected.title) : ""
  const Page = selected?.page ? CATEGORY_PAGES[selected.page] : null
  // Sync's steps replace the page title with their own under a Back link.
  const ownsHeader = selected?.page === "sync"

  return (
    <Modal
      open
      bare
      onClose={close}
      escapeHandledInside={escapeHandledInside}
      title={t("Settings", "Title")}
      closeButton={false}
      size="xl"
    >
      <SettingsNav
        categories={categories}
        selectedId={searching ? "" : (selected?.id ?? "")}
        onSelect={selectCategory}
        query={query}
        onQueryChange={setQuery}
        onSubmitQuery={submitQuery}
      />

      <div ref={body} className="scroll-thin relative min-w-0 flex-1 overflow-y-auto py-10">
        <IconButton label={t("Common", "Close")} icon="x" onClick={close} className="absolute right-3 top-3" />
        <div className="mx-auto mb-6 hidden w-[calc(100%-32px)] max-w-[620px] max-md:block">
          <SearchField
            className="mb-3 flex-none"
            value={query}
            onChange={setQuery}
            placeholder={t("Settings", "SearchPlaceholder")}
            onEnter={submitQuery}
          />
          <SelectControl
            size="row"
            className="w-full"
            label={t("Settings", "Title")}
            value={selected?.id ?? ""}
            choices={categories.map((c) => ({
              value: c.id,
              label: t("Settings", c.title),
            }))}
            onChange={selectCategory}
          />
        </div>
        <div
          key={shown}
          className="mx-auto w-[calc(100%-120px)] max-w-[620px] animate-[fade-in_var(--duration-normal)_var(--ease-out)] max-md:w-[calc(100%-32px)]"
        >
          {searching ? (
            <SettingsSearchResults query={query} matches={matches} pages={pageHits} onOpenPage={selectCategory} />
          ) : selected ? (
            <>
              {selected.section === "modules" ? (
                <ModuleHead icon={selected.icon} title={title} />
              ) : null}
              <SettingsPageShell title={selected.section === "modules" || ownsHeader ? undefined : title}>
                {Page ? (
                  <Page />
                ) : (
                  selected.groups.map((group) => <SettingsGroupView key={group.id} group={group} context={context} />)
                )}
              </SettingsPageShell>
            </>
          ) : null}

          {!loaded ? <p className="sr-only">{t("Settings", "LoadingSettings")}</p> : null}
        </div>
      </div>
    </Modal>
  )
}
