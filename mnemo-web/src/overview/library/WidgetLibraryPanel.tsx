import { QueryClientProvider } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS, PRESS } from "@/components/ui/interaction"
import { IconButton } from "@/components/ui/icon-button"
import { Modal } from "@/components/ui/modal"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"

import { removeWithUndo } from "../removal"
import { createSampleClient } from "../sample-data"
import { useOverviewStore } from "../store"
import { allWidgets } from "../widgets/registry"
import { LIBRARY_CATEGORIES, type LibraryFilter } from "./categories"
import { matches, searchBlob } from "./search"
import { resetWithUndo } from "./reset"
import { WidgetLibraryCard } from "./WidgetLibraryCard"

/**
 * The gallery.
 *
 * A real modal, unlike the panel this replaces. The board behind it is not meant to be operable
 * while it is open, and `isModalOpen()` reads the `role="dialog"` the Modal stamps, so every window
 * shortcut is suppressed for as long as it is up. Escape belongs to the Modal for the same reason;
 * the route's edit-mode handler sees the press stopped before it can end the session.
 *
 * Picking a widget adds it at its default size and closes the library. Size is set on the board.
 */
export function WidgetLibraryPanel() {
  const t = useT()
  const bundle = useI18nStore((state) => state.bundle)
  const isOpen = useOverviewStore((state) => state.isLibraryOpen)
  const closeLibrary = useOverviewStore((state) => state.closeLibrary)
  const addWidget = useOverviewStore((state) => state.addWidget)
  const draft = useOverviewStore((state) => state.draft)

  // Rebuilt on every open, so the sample days follow the clock.
  const sampleClient = useMemo(() => (isOpen ? createSampleClient(t) : null), [isOpen, t])

  const [filter, setFilter] = useState<LibraryFilter>("all")
  const [query, setQuery] = useState("")

  // Live per-type count off the draft, recomputed as tiles are added or removed behind the dialog.
  const counts = useMemo(() => {
    const byId = new Map<string, number>()
    for (const widget of draft) byId.set(widget.widgetId, (byId.get(widget.widgetId) ?? 0) + 1)
    return byId
  }, [draft])

  const entries = useMemo(() => {
    return allWidgets().map(({ manifest }) => {
      const title = t(manifest.ns, manifest.displayNameKey ?? "Title")
      const description = t(manifest.ns, manifest.descriptionKey ?? "Description")
      // The gallery description is only authored for some widgets; it still feeds the search even
      // though the cards no longer print it.
      const gallery = bundle[manifest.ns]?.["GalleryDescription"] ?? ""
      return { manifest, title, blob: searchBlob({ title, description, gallery, author: manifest.author }) }
    })
  }, [t, bundle])

  const shown = entries.filter(
    (entry) => (filter === "all" || entry.manifest.category === filter) && matches(entry.blob, query),
  )

  return (
    <Modal
      open={isOpen}
      onClose={closeLibrary}
      title={t("WidgetLibrary", "Title")}
      closeLabel={t("WidgetLibrary", "Close")}
      bare
      width={1020}
      className="h-[min(660px,calc(100vh-64px))] [--frame:var(--well)]"
    >
      <div className="flex w-[240px] shrink-0 flex-col bg-frame px-2 py-3">
        <label className="mx-1 mb-2.5 mt-0.5 flex h-8 items-center gap-2 rounded-lg bg-frame-hover px-2.5 text-ink-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
          <AppIcon name="search" size={15} strokeWidth={1.7} className="shrink-0" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("WidgetLibrary", "SearchPlaceholder")}
            aria-label={t("WidgetLibrary", "SearchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-3 focus:outline-none"
          />
        </label>
        <nav aria-label={t("WidgetLibrary", "Categories")} className="scroll-thin min-h-0 flex-1 space-y-px overflow-y-auto">
          {LIBRARY_CATEGORIES.map((category) => {
            const count =
              category.id === "all"
                ? entries.length
                : entries.filter((entry) => entry.manifest.category === category.id).length
            const selected = filter === category.id
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setFilter(category.id)}
                className={`flex h-[30px] w-full items-center gap-2.5 rounded-md px-2 text-[14px] transition-colors ${FOCUS} ${
                  selected ? "bg-frame-active font-medium text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink"
                }`}
                style={{ transitionDuration: "var(--duration-fast)" }}
              >
                <AppIcon name={category.icon} size={16} strokeWidth={1.6} className="shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate text-left">{t("WidgetLibrary", category.labelKey)}</span>
                <span className="shrink-0 text-[12.5px] tabular-nums text-ink-3">{count || ""}</span>
              </button>
            )
          })}
        </nav>
        <button
          type="button"
          onClick={() => void resetWithUndo(t)}
          className={`mt-2 h-8 shrink-0 rounded-md px-2 text-left text-[13px] text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink ${PRESS} ${FOCUS}`}
          style={{ transitionDuration: "var(--duration-fast)" }}
        >
          {t("Overview", "ResetToDefault")}
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center pb-2.5 pl-[30px] pr-3.5 pt-5">
          <h2 className="flex-1 text-[20px] font-bold tracking-[-0.012em] text-ink">{t("WidgetLibrary", "Title")}</h2>
          <IconButton icon="x" label={t("WidgetLibrary", "Close")} onClick={closeLibrary} />
        </header>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-1">
          {shown.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <AppIcon name="store" size={24} strokeWidth={1.4} className="text-ink-icon" />
              <p className="text-[13px] text-ink-2">
                {filter === "community" ? t("WidgetLibrary", "CommunityEmpty") : t("WidgetLibrary", "NoResults")}
              </p>
              <p className="max-w-[280px] text-[12px] text-ink-3">
                {filter === "community" ? t("WidgetLibrary", "CommunityEmptyHint") : t("WidgetLibrary", "NoResultsHint")}
              </p>
            </div>
          ) : (
            sampleClient && (
              <QueryClientProvider client={sampleClient}>
                <div className="grid grid-cols-3 gap-2.5">
                  {shown.map((entry) => (
                    <WidgetLibraryCard
                      key={entry.manifest.widgetId}
                      manifest={entry.manifest}
                      title={entry.title}
                      count={counts.get(entry.manifest.widgetId) ?? 0}
                      onRemove={() => {
                        const last = draft.findLast((widget) => widget.widgetId === entry.manifest.widgetId)
                        if (last) removeWithUndo(t, last.instanceId, { moveFocus: false })
                      }}
                      onAdd={() => {
                        addWidget(entry.manifest)
                        closeLibrary()
                      }}
                    />
                  ))}
                </div>
              </QueryClientProvider>
            )
          )}
        </div>
      </div>
    </Modal>
  )
}
