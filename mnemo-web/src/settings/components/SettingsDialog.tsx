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

import { SelectControl } from "./controls/SelectControl"
import { ModuleHead, SettingsPageShell } from "./kit"
import { KeyboardPage } from "./pages/KeyboardPage"
import { ProofingPage } from "./pages/ProofingPage"
import { StorageDataPage } from "./pages/StorageDataPage"
import { SettingsGroupView } from "./SettingsGroupView"
import { SettingsNav } from "./SettingsNav"
import { SettingsSearchResults } from "./SettingsSearchResults"

/** The pages that render one bespoke surface instead of schema rows. */
const CATEGORY_PAGES: Record<SettingsPageId, ComponentType> = {
  keyboard: KeyboardPage,
  proofing: ProofingPage,
  storage: StorageDataPage,
}

/** Marks of something inside that answers Escape itself: a shortcut being recorded, a text field with an edit to revert. */
const ESCAPE_OWNER_SELECTOR = "[data-keybind-recording],[data-escape-reverts]:focus"

function escapeHandledInside(): boolean {
  return document.querySelector(ESCAPE_OWNER_SELECTOR) !== null
}

/**
 * Settings as a dialog over whatever page is open: a rail with search on the left, the selected
 * page in a column that scrolls on its own on the right. Everything on a page comes from walking
 * the schema, so adding a setting is a schema edit.
 */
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
  const context = useMemo(() => ({ developerGateUnlocked, developerMode }), [developerGateUnlocked, developerMode])

  const categories = visibleCategories(context)
  const wanted = page.toLowerCase()
  // Turning developer mode off while on its page falls back rather than blanking.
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
  const description = selected?.subtitle ? t("Settings", selected.subtitle) : undefined
  const Page = selected?.page ? CATEGORY_PAGES[selected.page] : null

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
        {/* The rail is hidden on a narrow window, so the pages are reached from here instead. */}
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
                <ModuleHead icon={selected.icon} title={title} description={description} />
              ) : null}
              <SettingsPageShell title={selected.section === "modules" ? undefined : title} description={selected.section === "modules" ? undefined : description}>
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
