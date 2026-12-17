import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { ApiError } from "@/api/client"
import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { Progress } from "@/components/ui/progress"
import { onAppEvent } from "@/events/subscribers"
import { formatCount, tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { invalidateLibrary } from "@/library/keys"
import { refreshNotesAfterImport } from "@/notes/api"
import { toast } from "@/stores/toast"

import { databaseListKey } from "../api"
import { cancelCsvImport, CSV_IMPORT_PROGRESS_EVENT, importCsv, uploadCsv, type CsvImportProgress, type CsvUpload } from "./api"
import { useCsvImport, type CsvImportTarget } from "./store"

const EXTENSIONS = [".csv", ".tsv", ".txt"]

/** The type names the dialog shows, the same words the property menu uses. */
const TYPE_KEYS: Record<string, string> = {
  title: "DatabasePropertyTypeTitle",
  text: "DatabasePropertyTypeText",
  number: "DatabasePropertyTypeNumber",
  check: "DatabasePropertyTypeCheck",
  date: "DatabasePropertyTypeDate",
}

type Step =
  | { kind: "pick" }
  | { kind: "reading"; fileName: string }
  | { kind: "preview"; upload: CsvUpload }
  | { kind: "importing"; upload: CsvUpload; done: number; total: number; cancelling: boolean }

export function ImportCsvOverlay() {
  const target = useCsvImport((state) => state.target)
  const close = useCsvImport((state) => state.close)
  if (!target) return null
  return <ImportCsvDialog target={target} onClose={close} />
}

function titleOf(fileName: string): string {
  const dot = fileName.lastIndexOf(".")
  return dot > 0 ? fileName.slice(0, dot) : fileName
}

function ImportCsvDialog({ target, onClose }: { target: CsvImportTarget; onClose: () => void }) {
  const t = useT()
  const e = (key: string, params?: Record<string, string | number>) => t("NotesEditor", key, params)
  const client = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>({ kind: "pick" })
  const [title, setTitle] = useState("")
  // The upload the dialog owns, so closing it can drop the staged file or stop the import.
  const owned = useRef<string | null>(null)
  // Set while the dialog is shown, so an upload that finishes after it closed is dropped too.
  const open = useRef(false)

  const errorCopy = {
    csv_empty: e("DatabaseCsvErrorEmpty"),
    csv_too_wide: e("DatabaseCsvErrorTooWide"),
    csv_too_large: e("DatabaseCsvErrorTooLarge"),
  }

  /** A refusal while sync is on is not the file's fault, so it is the toast's title rather than a reason under one. */
  function warn(title: string, error: unknown) {
    if (error instanceof ApiError && error.code === "databases_sync_on") toast.warning(e("DatabaseSyncOnToast"))
    else toast.warning(title, { description: describeError(t, error, errorCopy) })
  }

  useEffect(() => {
    open.current = true
    return () => {
      open.current = false
      if (owned.current) void cancelCsvImport(owned.current)
    }
  }, [])

  const importing = step.kind === "importing" ? step.upload.uploadId : null
  useEffect(() => {
    if (!importing) return undefined
    return onAppEvent(CSV_IMPORT_PROGRESS_EVENT, (event) => {
      const progress = event.data as CsvImportProgress
      if (progress.importId !== importing || progress.phase !== "writing") return
      setStep((current) =>
        current.kind === "importing" && current.upload.uploadId === importing
          ? { ...current, done: Math.max(current.done, progress.done), total: progress.total }
          : current,
      )
    })
  }, [importing])

  async function choose(file: File) {
    setStep({ kind: "reading", fileName: file.name })
    try {
      const upload = await uploadCsv(file)
      if (!open.current) {
        void cancelCsvImport(upload.uploadId)
        return
      }
      owned.current = upload.uploadId
      setTitle(titleOf(upload.fileName))
      setStep({ kind: "preview", upload })
    } catch (error) {
      if (!open.current) return
      warn(e("DatabaseCsvReadFailed"), error)
      setStep({ kind: "pick" })
    }
  }

  async function run(upload: CsvUpload) {
    setStep({ kind: "importing", upload, done: 0, total: upload.rowCount + 1, cancelling: false })
    try {
      const imported = await importCsv({ uploadId: upload.uploadId, folderId: target.folderId, title: title.trim() })
      owned.current = null
      void client.invalidateQueries({ queryKey: databaseListKey })
      await refreshNotesAfterImport(client)
      invalidateLibrary(client)
      toast.success(tPlural(t, "NotesEditor", "DatabaseCsvImported", imported.rowCount), {
        description: imported.warnings.map((warning) => e(warning)).join(" ") || undefined,
      })
      onClose()
      navigate("notes", imported.hostNoteId)
    } catch (error) {
      owned.current = null
      if (error instanceof ApiError && error.code === "import_cancelled") {
        toast.info(e("DatabaseCsvCancelled"))
      } else {
        warn(e("DatabaseCsvImportFailed"), error)
      }
      onClose()
    }
  }

  function cancel() {
    if (step.kind === "importing") {
      setStep({ ...step, cancelling: true })
      void cancelCsvImport(step.upload.uploadId)
      return
    }
    onClose()
  }

  const busy = step.kind === "reading" || step.kind === "importing"
  const rows = step.kind === "importing" ? Math.max(0, Math.min(step.done, step.total) - 1) : 0

  return (
    <Modal
      open
      onClose={cancel}
      title={e("DatabaseCsvImportTitle")}
      subtitle={e("DatabaseCsvImportSubtitle")}
      closeButton={false}
      dismissOnBackdrop={!busy}
      size="md"
      footer={
        <>
          <span />
          <div className="flex items-center gap-2">
            <Button variant="ghost" disabled={step.kind === "importing" && step.cancelling} onClick={cancel}>
              {t("Common", "Cancel")}
            </Button>
            {step.kind === "preview" ? (
              <Button onClick={() => void run(step.upload)}>{e("DatabaseCsvImport")}</Button>
            ) : step.kind === "pick" ? (
              <Button onClick={() => input.current?.click()}>{e("DatabaseCsvChooseFile")}</Button>
            ) : null}
          </div>
        </>
      }
    >
      <input
        ref={input}
        type="file"
        hidden
        accept={EXTENSIONS.join(",")}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          if (file) void choose(file)
        }}
      />
      <div className="min-w-0 flex-1 px-5 pb-4 pt-1">
        {step.kind === "pick" ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            className="flex h-28 w-full flex-col items-center justify-center gap-2 rounded-lg text-[13px] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] outline-none transition-colors hover:bg-frame-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
          >
            <AppIcon name="upload" size={18} />
            {e("DatabaseCsvChooseFile")}
          </button>
        ) : null}

        {step.kind === "reading" ? (
          <div className="py-6">
            <Progress label={e("DatabaseCsvReading")} />
            <p className="mt-3 truncate text-[13px] text-ink-2">{e("DatabaseCsvReading")}</p>
          </div>
        ) : null}

        {step.kind === "preview" ? (
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-ink-2">{e("DatabaseCsvNameLabel")}</span>
              <span className="flex h-9 items-center rounded-md bg-frame-hover px-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]">
                <input
                  autoFocus
                  value={title}
                  maxLength={1000}
                  onChange={(event) => setTitle(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void run(step.upload)
                  }}
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none"
                />
              </span>
            </label>
            <div>
              <div className="flex items-baseline justify-between">
                <span className="text-[12.5px] font-medium text-ink-2">{e("DatabaseCsvColumns")}</span>
                <span className="text-[12px] tabular-nums text-ink-3">
                  {tPlural(t, "NotesEditor", "DatabaseCsvRows", step.upload.rowCount)}
                </span>
              </div>
              <ul className="mt-2 max-h-56 overflow-y-auto rounded-lg shadow-[inset_0_0_0_1px_var(--line)]">
                {step.upload.columns.map((column, index) => (
                  <li key={index} className="flex h-8 items-center gap-3 px-3 text-[13px]">
                    <span className="min-w-0 flex-1 truncate text-ink">{column.name || e(TYPE_KEYS[column.type] ?? "DatabasePropertyTypeText")}</span>
                    <span className="shrink-0 text-ink-3">{e(TYPE_KEYS[column.type] ?? "DatabasePropertyTypeText")}</span>
                  </li>
                ))}
              </ul>
            </div>
            {step.upload.warnings.length > 0 ? (
              <ul className="flex flex-col gap-1 text-[12.5px] text-ink-2">
                {step.upload.warnings.map((warning) => (
                  <li key={warning}>{e(warning)}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        {step.kind === "importing" ? (
          <div className="py-6">
            <Progress
              value={step.total > 1 ? (rows / (step.total - 1)) * 100 : undefined}
              label={e("DatabaseCsvImportingLabel")}
            />
            <p className="mt-3 text-[13px] tabular-nums text-ink-2">
              {step.cancelling
                ? e("DatabaseCsvCancelling")
                : e("DatabaseCsvImporting", { done: formatCount(rows), total: formatCount(step.upload.rowCount) })}
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
