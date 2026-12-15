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
import { Segmented } from "@/components/ui/segmented"
import { tPlural } from "@/i18n/plural"
import { useI18nStore } from "@/i18n/store"
import { useT } from "@/i18n/useT"
import { formatChord, isMac } from "@/keybinds/chord"
import { cn } from "@/lib/utils"
import { formatFileSize } from "@/components/transfer/import-queue"
import { noteQueryOptions } from "@/notes/api"
import { useEquationAlign } from "@/notes/page/useEquationAlign"
import { SelectControl } from "@/settings/components/controls/SelectControl"
import { toast } from "@/stores/toast"

import { fetchNotePdfHeader, fetchNotePdfPreview, saveNotePdf, saveNotePdfHeader } from "./api"
import { HeaderFieldRow } from "./components/HeaderFieldRow"
import { PdfGroup } from "./components/PdfGroup"
import { PdfPreview, type PdfPreviewHandle } from "./components/PdfPreview"
import { PdfRow } from "./components/PdfRow"
import { PdfStep } from "./components/PdfStep"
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
  const [tab, setTab] = useState<SettingsTab>("page")
  // Waits for the remembered header so opening does not compile twice.
  const [headerLoaded, setHeaderLoaded] = useState(false)
  // A header that could not be read starts empty and is written only when entered.
  const headerReadFailed = useRef(false)
  const previewHandle = useRef<PdfPreviewHandle | null>(null)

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
    void client
      .fetchQuery(noteQueryOptions(target.noteId))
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

  const goTo = (index: number) => {
    const next = Math.max(0, Math.min(pageCount - 1, index))
    setView(next)
    previewHandle.current?.goTo(next)
  }

  const paperLabel = nt(PAPER_KEYS[options.paper])
  const summary = nt("PdfPreviewSummary", {
    0: tPlural(t, "Notes", "PdfPageCount", pageCount, { 0: pageCount }),
    1: paperLabel,
    2: nt(options.landscape ? "PdfOrientationLandscape" : "PdfOrientationPortrait"),
    3: formatFileSize(preview?.byteLength ?? 0),
  })

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      size="xl"
      // The height left after the header and footer sets the page size.
      maxHeight="min(820px, 92vh)"
      className="h-[min(820px,92vh)]"
      title={nt("PdfExportTitle")}
      subtitle={target.title.trim() || nt("Untitled")}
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
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <label className="flex h-9 w-[224px] shrink-0 items-center gap-1.5 rounded-lg px-2.5 shadow-[0_0_0_1px_var(--line)] focus-within:shadow-[0_0_0_1.5px_var(--solid)]">
              <AppIcon name="notes/page" size={14} className="shrink-0 text-ink-icon" />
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
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-3"
              />
              {/* Shown and never typed so the file is not named Note.pdf.pdf. */}
              <span className="shrink-0 font-mono text-[12px] text-ink-3">.pdf</span>
            </label>

            {canChoose && (
              <>
                <div
                  className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 shadow-[0_0_0_1px_var(--line)]"
                  title={destination}
                >
                  <AppIcon name="common/folder" size={14} className="shrink-0 text-ink-icon" />
                  <span
                    className="min-w-0 flex-1 truncate text-[13px] text-ink"
                    aria-label={nt("PdfDestinationFolder")}
                  >
                    {destination}
                  </span>
                </div>
                <Button variant="outline" className="h-9 shrink-0" disabled={busy} onClick={() => void browse()}>
                  {nt("PdfBrowse")}
                </Button>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" disabled={busy} onClick={onClose}>
              {common("Cancel")}
            </Button>
            <Button
              variant="solid"
              disabled={busy || !ready}
              onClick={() => void doExport()}
              trailing={<span className="ml-1 text-[11.5px] font-normal opacity-55">{SHORTCUT_HINT}</span>}
            >
              {common("Save")}
            </Button>
          </div>
        </>
      }
    >
      <div className="scroll-thin flex min-h-[540px] w-[336px] shrink-0 flex-col overflow-y-auto border-r border-line-soft px-5 pb-5 pt-0.5">
        <Segmented
          className="mb-3 shrink-0 [&_button]:flex-auto [&_button]:px-2"
          label={nt("PdfTabsLabel")}
          value={tab}
          onChange={setTab}
          options={[
            { value: "page", label: nt("PdfTabPage") },
            { value: "content", label: nt("PdfTabContent") },
            { value: "headerFooter", label: nt("PdfTabHeaderFooter") },
          ]}
        />
        {tab === "page" && (
          <div role="group" aria-label={nt("PdfTabPage")} className="[&>*+*]:border-t [&>*+*]:border-line-soft">
            <PdfRow label={nt("PdfPaperSize")}>
              <SelectControl
                label={nt("PdfPaperSize")}
                value={options.paper}
                onChange={(value) => set("paper", value as PaperId)}
                choices={PAPERS.map((paper) => ({ value: paper, label: nt(PAPER_KEYS[paper]) }))}
                className="min-w-[112px]"
              />
            </PdfRow>
            <PdfRow label={nt("PdfOrientation")}>
              <Segmented
                className="w-[176px]"
                label={nt("PdfOrientation")}
                value={options.landscape ? "wide" : "tall"}
                onChange={(value) => set("landscape", value === "wide")}
                options={[
                  { value: "tall", label: nt("PdfOrientationPortrait") },
                  { value: "wide", label: nt("PdfOrientationLandscape") },
                ]}
              />
            </PdfRow>
            <PdfRow label={nt("PdfMargins")} hint={nt("PdfMillimetres", { 0: MARGIN_MM[options.margin] })}>
              <Segmented
                className="w-[168px]"
                label={nt("PdfMargins")}
                value={options.margin}
                onChange={(value) => set("margin", value as MarginId)}
                options={MARGINS.map((margin) => ({ value: margin, label: nt(MARGIN_KEYS[margin]) }))}
              />
            </PdfRow>
            <PdfRow label={nt("PdfBaseFontSize")}>
              <SelectControl
                label={nt("PdfBaseFontSize")}
                value={options.fontSize}
                onChange={(value) => set("fontSize", value as FontSizeId)}
                choices={FONT_SIZES.map((size) => ({
                  value: size,
                  label: `${nt(FONT_SIZE_KEYS[size])} · ${nt("PdfPoints", { 0: FONT_SIZE_PT[size] })}`,
                }))}
                className="min-w-[132px]"
              />
            </PdfRow>
          </div>
        )}

        {tab === "headerFooter" && (
          <div role="group" aria-label={nt("PdfTabHeaderFooter")}>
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
                    className="min-w-[132px]"
                  />
                </PdfRow>
              )}
            </PdfGroup>
          </div>
        )}

        {tab === "content" && (
          <div role="group" aria-label={nt("PdfTabContent")} className="[&>*+*]:border-t [&>*+*]:border-line-soft">
            <PdfToggle label={nt("PdfIncludeTitle")} on={options.includeTitle} onChange={(v) => set("includeTitle", v)} />
            <PdfToggle label={nt("PdfIncludeTags")} on={options.includeTags} onChange={(v) => set("includeTags", v)} />
            <PdfToggle
              label={nt("PdfRenderHighlights")}
              on={options.renderColors}
              onChange={(v) => set("renderColors", v)}
            />
            <PdfToggle label={nt("PdfRenderImages")} on={options.renderImages} onChange={(v) => set("renderImages", v)} />
            <PdfToggle
              label={nt("PdfIncludeSubpages")}
              hint={nt("PdfIncludeSubpagesHint")}
              on={options.renderSubpages}
              onChange={(v) => set("renderSubpages", v)}
            />
          </div>
        )}
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas-sunken">
        <div className="flex h-11 shrink-0 items-center gap-2 px-4">
          <span className="min-w-0 truncate text-[12px] text-ink-3">
            {previewState === "error" ? nt("PdfPreviewError") : preview ? summary : nt("PdfPreviewLoading")}
          </span>
          <div className="flex-1" />

          {pageCount > 1 && (
            <div className="flex items-center gap-0.5">
              <PdfStep label={nt("PdfPreviousPage")} disabled={view === 0} onClick={() => goTo(view - 1)}>
                <AppIcon name="common/chevron-left" size={16} strokeWidth={1.8} />
              </PdfStep>
              <span className="min-w-[52px] text-center text-[12px] tabular-nums text-ink-2">
                {view + 1} / {pageCount}
              </span>
              <PdfStep
                label={nt("PdfNextPage")}
                disabled={view === pageCount - 1}
                onClick={() => goTo(view + 1)}
              >
                <AppIcon name="common/chevron-right" size={16} strokeWidth={1.8} />
              </PdfStep>
            </div>
          )}

          {zoomState(zoom, scale) === "custom" && (
            <span className="min-w-[36px] text-right text-[12px] tabular-nums text-ink-2">
              {Math.round(scale * 100)}%
            </span>
          )}
          <Segmented
            className="w-[112px]"
            label={nt("PdfZoom")}
            value={zoomState(zoom, scale) as "fit" | "full"}
            onChange={(value) => setZoom(value === "fit" ? "fit" : 1)}
            options={[
              { value: "fit", label: nt("PdfZoomFit") },
              { value: "full", label: nt("PdfZoomFull") },
            ]}
          />
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <PdfPreview
            data={preview}
            zoom={zoom}
            onZoom={setZoom}
            onScale={setScale}
            handleRef={previewHandle}
            onLoaded={setPageCount}
            onView={setView}
            onError={() => setPreviewState("error")}
          />
          {previewState !== "ready" && (
            <div
              className={cn(
                "absolute inset-0 grid place-items-center text-[12.5px] text-ink-3",
                preview && "bg-canvas-sunken/70",
              )}
            >
              {previewState === "error" ? nt("PdfPreviewError") : nt("PdfPreviewLoading")}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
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
