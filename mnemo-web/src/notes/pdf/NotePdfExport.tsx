import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import {
  announceExport,
  chooseExportTarget,
  exportSaveOptions,
  fetchExportFolders,
  type ChosenTarget,
} from "@/api/export-file"
import { describeError } from "@/api/error-copy"
import { databaseIdsOf, pdfDatabaseViews, type PdfDatabaseView } from "@/databases/export/pdf-views"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { FOCUS } from "@/components/ui/interaction"
import { Segmented } from "@/components/ui/segmented"
import { Tabs } from "@/components/ui/tabs"
import { Tooltip } from "@/components/ui/tooltip"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatChord, isMac } from "@/keybinds/chord"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"
import { noteQueryOptions } from "@/notes/api"
import { useEquationAlign } from "@/notes/page/useEquationAlign"
import { saveOpenNote } from "@/notes/save/open-note"
import { SelectControl } from "@/settings/components/controls/SelectControl"
import { toast } from "@/stores/toast"

import { fetchNotePdfHeader, fetchNotePdfPreview, saveNotePdf, saveNotePdfHeader } from "./api"
import { HeaderFieldRow } from "./components/HeaderFieldRow"
import { PdfGroup } from "./components/PdfGroup"
import { PdfPreview } from "./components/PdfPreview"
import { PdfRow } from "./components/PdfRow"
import { PdfToggle } from "./components/PdfToggle"
import { zoomState, type PdfZoom } from "./components/pdf-zoom"
import {
  DEFAULT_PDF_OPTIONS,
  FONT_SIZE_PT,
  MARGIN_MM,
  MAX_HEADER_FIELDS,
  firstFreePosition,
  headerBody,
  newHeaderField,
  pageNumberSample,
  folderOf,
  sanitizeFileStem,
  stemOf,
  toRequestBody,
  type FontSizeId,
  type HeaderField,
  type HeaderPosition,
  type MarginId,
  type PaperId,
  type PdfOptions,
} from "./options"
import type { NotePdfTarget } from "./store"

const SHORTCUT_HINT = formatChord("Primary+Enter")
const PREVIEW_DEBOUNCE_MS = 280

type PreviewState = "loading" | "ready" | "error"
type SettingsTab = "page" | "content" | "headerFooter"

export function NotePdfExport({ target, onClose }: { target: NotePdfTarget; onClose: () => void }) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const common = (key: string) => t("Common", key)

  const equationAlign = useEquationAlign()
  const [options, setOptions] = useState<PdfOptions>({ ...DEFAULT_PDF_OPTIONS, equationAlign })
  const [stem, setStem] = useState(() => sanitizeFileStem(target.title).trim())
  const [zoom, setZoom] = useState<PdfZoom>("fit")
  const [scale, setScale] = useState(1)
  const [preview, setPreview] = useState<ArrayBuffer | null>(null)
  const [previewState, setPreviewState] = useState<PreviewState>("loading")
  const [pageCount, setPageCount] = useState(1)
  const [view, setView] = useState(0)
  const [busy, setBusy] = useState(false)
  const orientationRef = useRef<HTMLDivElement | null>(null)
  const [tab, setTab] = useState<SettingsTab>("page")
  // Waits for the remembered header so opening does not compile twice.
  const [headerLoaded, setHeaderLoaded] = useState(false)
  // A header that could not be read starts empty and is written only when entered.
  const headerReadFailed = useRef(false)

  // Held until Save uses it. Null means Save opens the chooser itself.
  const [chosen, setChosen] = useState<ChosenTarget | null>(null)
  const [lastFolder, setLastFolder] = useState("")
  const [canChoose, setCanChoose] = useState(false)

  // The rows and columns of the view open in each database so the PDF prints what the page shows. Null until read
  // so the first preview already has them.
  const client = useQueryClient()
  const language = useI18nStore((state) => state.language)
  const [databaseViews, setDatabaseViews] = useState<Record<string, PdfDatabaseView> | null>(null)
  useEffect(() => {
    let live = true
    // The host prints the note as stored. An open note is saved first and the first preview and Save wait for
    // that.
    void saveOpenNote(target.noteId)
      .then((stored) => {
        if (live && !stored) toast.warning(t("Common", "ExportUnsaved"))
        return client.fetchQuery(noteQueryOptions(target.noteId))
      })
      .then((note) => {
        const ids = databaseIdsOf(note.blocks)
        return ids.length === 0 ? {} : pdfDatabaseViews(client, ids, language)
      })
      .catch(() => ({}))
      .then((views) => {
        if (live) setDatabaseViews(views)
      })
    return () => {
      live = false
    }
  }, [client, target.noteId, language])

  useEffect(() => {
    setOptions((current) => ({ ...current, equationAlign }))
  }, [equationAlign])

  const set = <K extends keyof PdfOptions>(key: K, value: PdfOptions[K]) =>
    setOptions((current) => ({ ...current, [key]: value }))

  const documentText = {
    wordedPageNumber: nt("PdfPageNumberWorded"),
    missingSubpageTitle: nt("PdfSubpageUntitled"),
  }

  const fallbackStem = sanitizeFileStem(target.title).trim() || nt("PdfDefaultFileName")
  const fileName = `${stem.trim() || fallbackStem}.pdf`

  // The server turns an aborted fetch into a killed compile, so each run aborts the last.
  const optionsKey = JSON.stringify(toRequestBody(options, documentText))
  useEffect(() => {
    if (!headerLoaded || databaseViews === null) return
    const controller = new AbortController()
    setPreviewState("loading")
    const timer = setTimeout(() => {
      fetchNotePdfPreview(target.noteId, options, documentText, controller.signal, databaseViews)
        .then((bytes) => {
          setPreview(bytes)
          setPreviewState("ready")
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setPreviewState("error")
          toast.warning(nt("PdfPreviewError"), { description: describeError(t, error) })
        })
    }, PREVIEW_DEBOUNCE_MS)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
    // Keyed on the serialized options and the note since nt and toast are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionsKey, target.noteId, headerLoaded, databaseViews])

  useEffect(() => {
    const controller = new AbortController()
    fetchNotePdfHeader(target.noteId, controller.signal)
      .then((header) => {
        const fields = header.headerFields.map((field) => newHeaderField(field.position as HeaderPosition, field.text))
        setOptions((current) => ({ ...current, headerFields: fields, skipFirstPage: header.skipFirstPage }))
      })
      .catch(() => {
        if (!controller.signal.aborted) headerReadFailed.current = true
      })
      .finally(() => {
        if (!controller.signal.aborted) setHeaderLoaded(true)
      })
    return () => controller.abort()
  }, [target.noteId])

  const setField = (id: number, patch: Partial<HeaderField>) =>
    setOptions((current) => ({
      ...current,
      headerFields: current.headerFields.map((field) => (field.id === id ? { ...field, ...patch } : field)),
    }))
  const addField = () =>
    setOptions((current) => {
      const position = firstFreePosition(current.headerFields)
      return position ? { ...current, headerFields: [...current.headerFields, newHeaderField(position)] } : current
    })
  const removeField = (id: number) =>
    setOptions((current) => ({ ...current, headerFields: current.headerFields.filter((field) => field.id !== id) }))

  useEffect(() => {
    if (view > pageCount - 1) setView(Math.max(0, pageCount - 1))
  }, [pageCount, view])

  useEffect(() => {
    let live = true
    fetchExportFolders()
      .then(({ available, folders }) => {
        if (!live) return
        setCanChoose(available)
        setLastFolder(folders[0] ?? "")
      })
      // The row hides when the destination cannot be read.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [])

  // Also waits for the database views. A quick Save would otherwise print every row in stored order.
  const ready = stem.trim().length > 0 && databaseViews !== null
  const destination = chosen?.status === "chosen" ? folderOf(chosen.path) : lastFolder

  const doExport = async () => {
    if (busy || !ready) return
    setBusy(true)
    try {
      const outcome = await saveNotePdf(
        target.noteId,
        options,
        documentText,
        { ...exportSaveOptions(common), fileName },
        chosen,
        databaseViews ?? undefined,
      )
      // A dismissed chooser leaves the dialog open.
      if (!announceExport(outcome, { title: nt("PdfExportCompleteTitle"), downloaded: nt("PdfExportCompleteMessage") })) {
        return
      }

      // Remember the choice only after the file is written. Cancel then never changes it.
      if (!headerReadFailed.current || options.headerFields.length > 0) {
        await saveNotePdfHeader(target.noteId, headerBody(options)).catch(() => undefined)
      }
      onClose()
    } catch (error) {
      toast.warning(nt("PdfExportFailedTitle"), {
        description: describeError(t, error),
      })
    } finally {
      setBusy(false)
    }
  }

  const browse = async () => {
    if (busy) return
    try {
      const picked = await chooseExportTarget({ ...exportSaveOptions(common), fileName })
      if (picked.status !== "chosen") return
      setChosen(picked)
      // The field follows the chooser so both match the file on disk.
      setStem(sanitizeFileStem(stemOf(picked.path)))
    } catch (error) {
      toast.warning(nt("PdfExportFailedTitle"), {
        description: describeError(t, error),
      })
    }
  }

  const folderName = destination.split(/[\\/]/).filter(Boolean).pop() ?? ""
  const zoomNow = zoomState(zoom, scale)
  const zoomChoices = [
    { value: "fit", label: nt("PdfZoomFit") },
    { value: "full", label: nt("PdfZoomFull") },
    ...(zoomNow === "custom" ? [{ value: "custom", label: `${String(Math.round(scale * 100))}%` }] : []),
  ]

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="xl"
      divided
      // The height left after the header and footer sets the page size.
      maxHeight="min(820px, 92vh)"
      className="h-[min(820px,92vh)]"
      title={nt("PdfExportTitle")}
      closeLabel={common("Close")}
      surface={{
        onKeyDown: (event) => {
          if ((isMac ? event.metaKey : event.ctrlKey) && event.key === "Enter") {
            event.preventDefault()
            void doExport()
          }
        },
      }}
      footer={
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <label className="flex h-8 w-[220px] shrink-0 items-center gap-1.5 rounded-md px-2.5 shadow-[inset_0_0_0_1px_var(--line)] transition-shadow duration-[var(--duration-fast)] focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
              <input
                value={stem}
                onChange={(event) => {
                  setStem(sanitizeFileStem(event.target.value))
                  // A changed name clears the held destination so Save asks again.
                  setChosen(null)
                }}
                aria-label={nt("PdfFileName")}
                spellCheck={false}
                placeholder={fallbackStem}
                className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
              />
              {/* Shown and never typed so the file is not named Note.pdf.pdf. */}
              <span className="shrink-0 text-[13.5px] text-ink-4">.pdf</span>
            </label>

            {canChoose && (
              <Button
                variant="outline"
                className="min-w-0 max-w-[220px] gap-[7px] px-2.5 text-[13px] font-normal"
                disabled={busy}
                title={destination || undefined}
                aria-label={nt("PdfDestinationFolderNamed", { 0: destination || nt("PdfBrowse") })}
                icon={<AppIcon name="common/folder" size={14} className="text-ink-3" />}
                onClick={() => void browse()}
              >
                <span className="truncate">{folderName || nt("PdfBrowse")}</span>
              </Button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {common("Cancel")}
            </Button>
            <Button
              variant="solid"
              className="font-semibold"
              disabled={busy || !ready}
              title={SHORTCUT_HINT}
              onClick={() => void doExport()}
            >
              {nt("PdfExportPickerTitle")}
            </Button>
          </div>
        </>
      }
    >
      <div className="flex w-[330px] shrink-0 flex-col">
        <div className="shrink-0 px-5 pt-1.5">
          <Tabs
            label={nt("PdfTabsLabel")}
            value={tab}
            onChange={setTab}
            items={[
              { value: "page", label: nt("PdfTabPage") },
              { value: "headerFooter", label: nt("PdfTabHeaderFooter") },
              { value: "content", label: nt("PdfTabContent") },
            ]}
          />
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-1.5">
          {tab === "page" && (
            <div role="group" aria-label={nt("PdfTabPage")}>
              <PdfRow label={nt("PdfPaperSize")}>
                <SelectControl
                  label={nt("PdfPaperSize")}
                  value={options.paper}
                  onChange={(value) => set("paper", value as PaperId)}
                  choices={PAPERS.map((paper) => ({
                    value: paper,
                    label: nt(PAPER_KEYS[paper]),
                    detail: nt("PdfPaperDimensions", paperSize(paper, options.landscape)),
                  }))}
                  className={SELECT}
                />
              </PdfRow>
              <PdfRow label={nt("PdfOrientation")}>
                <div ref={orientationRef} role="radiogroup" aria-label={nt("PdfOrientation")} className="flex gap-1.5">
                  {ORIENTATIONS.map((each, index) => {
                    const on = options.landscape === each.landscape
                    return (
                      <Tooltip key={each.key} label={nt(each.key)}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={on}
                          aria-label={nt(each.key)}
                          tabIndex={on ? 0 : -1}
                          onClick={() => set("landscape", each.landscape)}
                          onKeyDown={(event) => {
                            const at = rovingIndex(event.key, index, ORIENTATIONS.length)
                            if (at === null) return
                            event.preventDefault()
                            set("landscape", ORIENTATIONS[at].landscape)
                            orientationRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus()
                          }}
                          className={cn(
                            "grid h-[30px] w-10 place-items-center rounded-md transition-[box-shadow,color] duration-[var(--duration-fast)]",
                            on
                              ? "text-ink shadow-[inset_0_0_0_1.5px_var(--ink)]"
                              : "text-ink-3 shadow-[inset_0_0_0_1px_var(--line)] hover:text-ink hover:shadow-[inset_0_0_0_1px_var(--ink-4)]",
                            FOCUS,
                          )}
                        >
                          <AppIcon name={each.icon} size={15} strokeWidth={1.75} />
                        </button>
                      </Tooltip>
                    )
                  })}
                </div>
              </PdfRow>
              <PdfRow label={nt("PdfMargins")}>
                <SelectControl
                  label={nt("PdfMargins")}
                  value={options.margin}
                  onChange={(value) => set("margin", value as MarginId)}
                  choices={MARGINS.map((margin) => ({
                    value: margin,
                    label: nt(MARGIN_KEYS[margin]),
                    detail: nt("PdfMillimetres", { 0: MARGIN_MM[margin] }),
                  }))}
                  className={SELECT}
                />
              </PdfRow>
              <PdfRow label={nt("PdfBaseFontSize")}>
                <SelectControl
                  label={nt("PdfBaseFontSize")}
                  value={options.fontSize}
                  onChange={(value) => set("fontSize", value as FontSizeId)}
                  choices={FONT_SIZES.map((size) => ({
                    value: size,
                    label: nt(FONT_SIZE_KEYS[size]),
                    detail: nt("PdfPoints", { 0: FONT_SIZE_PT[size] }),
                  }))}
                  className={SELECT}
                />
              </PdfRow>
            </div>
          )}

          {tab === "headerFooter" && (
            <div role="group" aria-label={nt("PdfTabHeaderFooter")} className="pt-2">
              <PdfGroup label={nt("PdfGroupHeader")}>
                <div className="space-y-2.5 py-2.5">
                  {options.headerFields.map((field) => (
                    <HeaderFieldRow
                      key={field.id}
                      field={field}
                      taken={options.headerFields.filter((other) => other.id !== field.id).map((other) => other.position)}
                      onChange={(patch) => setField(field.id, patch)}
                      onRemove={() => removeField(field.id)}
                      labels={{
                        text: nt("PdfHeaderText"),
                        placeholder: nt("PdfHeaderPlaceholder"),
                        position: nt("PdfHeaderPosition"),
                        remove: nt("PdfHeaderRemoveField"),
                        left: nt("PdfPageNumberLeft"),
                        center: nt("PdfPageNumberCenter"),
                        right: nt("PdfPageNumberRight"),
                      }}
                    />
                  ))}
                  {options.headerFields.length < MAX_HEADER_FIELDS && (
                    <button
                      type="button"
                      onClick={addField}
                      className="flex items-center gap-1.5 rounded-md py-0.5 text-[13px] text-ink-2 transition-colors hover:text-ink focus-visible:shadow-[0_0_0_1.5px_var(--solid)] focus-visible:outline-none"
                    >
                      <AppIcon name="common/plus" size={13} strokeWidth={1.8} />
                      {nt("PdfHeaderAddField")}
                    </button>
                  )}
                </div>
                <PdfToggle
                  label={nt("PdfHeaderSkipFirstPage")}
                  on={options.skipFirstPage}
                  onChange={(v) => set("skipFirstPage", v)}
                />
              </PdfGroup>

              <PdfGroup label={nt("PdfPageNumberPosition")} className="mt-5">
                <div className="py-2">
                  <Segmented
                    label={nt("PdfPageNumberPosition")}
                    value={options.pageNumbers}
                    onChange={(value) => set("pageNumbers", value)}
                    options={[
                      { value: "none", label: nt("PdfPageNumberNone") },
                      { value: "left", label: nt("PdfPageNumberLeft") },
                      { value: "center", label: nt("PdfPageNumberCenter") },
                      { value: "right", label: nt("PdfPageNumberRight") },
                    ]}
                  />
                </div>
                {options.pageNumbers !== "none" && (
                  <PdfRow label={nt("PdfPageNumberStyle")}>
                    <SelectControl
                      label={nt("PdfPageNumberFormat")}
                      value={options.pageNumberStyle}
                      onChange={(value) => set("pageNumberStyle", value as PdfOptions["pageNumberStyle"])}
                      choices={PAGE_NUMBER_STYLES.map((style) => ({
                        value: style,
                        label: pageNumberSample(style, view + 1, pageCount, documentText.wordedPageNumber),
                      }))}
                      className={SELECT}
                    />
                  </PdfRow>
                )}
              </PdfGroup>
            </div>
          )}

          {tab === "content" && (
            <div role="group" aria-label={nt("PdfTabContent")} className="pt-1">
              <PdfToggle label={nt("PdfIncludeTitle")} on={options.includeTitle} onChange={(v) => set("includeTitle", v)} />
              <PdfToggle label={nt("PdfIncludeTags")} on={options.includeTags} onChange={(v) => set("includeTags", v)} />
              <PdfToggle
                label={nt("PdfIncludeSubpages")}
                hint={nt("PdfIncludeSubpagesHint")}
                on={options.renderSubpages}
                onChange={(v) => set("renderSubpages", v)}
              />
              <PdfToggle
                label={nt("PdfRenderHighlights")}
                on={options.renderColors}
                onChange={(v) => set("renderColors", v)}
              />
              <PdfToggle label={nt("PdfRenderImages")} on={options.renderImages} onChange={(v) => set("renderImages", v)} />
            </div>
          )}
        </div>
      </div>

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col border-l border-line-soft bg-[var(--well)]">
        <PdfPreview
          data={preview}
          zoom={zoom}
          onZoom={setZoom}
          onScale={setScale}
          onLoaded={setPageCount}
          onView={setView}
          onError={() => setPreviewState("error")}
        />
        {previewState !== "ready" && (
          <div
            className={cn(
              "absolute inset-0 grid place-items-center text-[12.5px] text-ink-3",
              preview && "bg-[color-mix(in_oklab,var(--well)_70%,transparent)]",
            )}
          >
            {previewState === "error" ? nt("PdfPreviewError") : nt("PdfPreviewLoading")}
          </div>
        )}
        <div className="absolute bottom-3 right-3">
          <SelectControl
            label={nt("PdfZoom")}
            value={zoomNow}
            onChange={(value) => {
              if (value === "fit") setZoom("fit")
              else if (value === "full") setZoom(1)
            }}
            choices={zoomChoices}
            className="h-7 min-w-0 gap-1.5 bg-canvas pl-2.5 pr-1.5"
          />
        </div>
      </div>
    </Modal>
  )
}

const SELECT = "h-[30px] w-[156px] min-w-0 pl-2.5"

const ORIENTATIONS = [
  { key: "PdfOrientationPortrait", landscape: false, icon: "rectangle-vertical" },
  { key: "PdfOrientationLandscape", landscape: true, icon: "rectangle-horizontal" },
] as const

const PAPER_MM: Record<PaperId, { 0: number; 1: number }> = {
  a4: { 0: 210, 1: 297 },
  letter: { 0: 216, 1: 279 },
  legal: { 0: 216, 1: 356 },
  a5: { 0: 148, 1: 210 },
}

function paperSize(paper: PaperId, landscape: boolean): { 0: number; 1: number } {
  const size = PAPER_MM[paper]
  return landscape ? { 0: size[1], 1: size[0] } : size
}

const PAPERS = ["a4", "letter", "legal", "a5"] as const
const PAPER_KEYS: Record<PaperId, string> = {
  a4: "PdfPaperA4",
  letter: "PdfPaperLetter",
  legal: "PdfPaperLegal",
  a5: "PdfPaperA5",
}

const MARGINS = ["narrow", "normal", "wide"] as const
const MARGIN_KEYS: Record<MarginId, string> = {
  narrow: "PdfMarginNarrow",
  normal: "PdfMarginNormal",
  wide: "PdfMarginWide",
}

const FONT_SIZES = ["small", "medium", "large", "xlarge"] as const
const FONT_SIZE_KEYS: Record<FontSizeId, string> = {
  small: "PdfFontSmall",
  medium: "PdfFontMedium",
  large: "PdfFontLarge",
  xlarge: "PdfFontExtraLarge",
}

const PAGE_NUMBER_STYLES = ["current", "currentAndTotal", "worded"] as const
