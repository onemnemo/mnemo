import { useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { describeError } from "@/api/error-copy"
import { announceExport, exportFileName, exportSaveOptions } from "@/api/export-file"
import { importingLabel, replaceLabel, REPLACE_BUTTON_CLASS } from "@/components/transfer/import-queue"
import { ConflictRow } from "@/components/transfer/ImportStatus"
import { ExportFormatList } from "@/components/transfer/ExportFormatList"
import { TransferShell, type TransferDirection } from "@/components/transfer/TransferShell"
import { AddButton } from "@/components/transfer/AddButton"
import { useImportPicker } from "@/components/transfer/useImportPicker"
import { useDroppedFiles } from "@/components/transfer/useDroppedFiles"
import { useConflictChoice, useExportFormat, useFormatsErrorToast, useItemPhrase, useResetConflict } from "@/components/transfer/useTransferDialog"
import { navigate } from "@/app/router"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { importConflicts } from "@/library/import/conflicts"
import { announceLibraryImport, refreshAfterImport } from "@/library/import/finish"
import { ImportList } from "@/library/import/ImportList"
import { acceptedExtensions } from "@/library/import/route"
import { useLibraryImport } from "@/library/import/useLibraryImport"
import { useFileDropCount } from "@/lib/useFileDrop"
import { toast } from "@/stores/toast"

import { runExport, useTransferFormatsQuery } from "./api"
import type { TransferTarget } from "./store"
import { exportFormats, exportKind } from "./transfer"

const FORMAT_KEYS: Record<string, { label: string; caption: string }> = {
  "flashcards.mnemo": { label: "TransferFormatArchive", caption: "TransferFormatCaptionMnemo" },
  "flashcards.csv": { label: "TransferFormatCsv", caption: "TransferFormatCaptionCsv" },
  "flashcards.anki": { label: "TransferFormatAnki", caption: "TransferFormatCaptionAnki" },
}

// Named TransferDialog since transfer.ts differs only in case and Windows cannot tell them apart.
export function TransferDialog({ target, onClose }: { target: TransferTarget; onClose: () => void }) {
  const t = useT()
  const fc = (key: string, params?: Record<string, string | number>) => t("Flashcards", key, params)
  const common = (key: string, params?: Record<string, string | number>) => t("Common", key, params)

  const client = useQueryClient()
  const formats = useTransferFormatsQuery(true)
  // An effect depends on it. The empty fallback must stay stable.
  const formatList = useMemo(() => formats.data ?? [], [formats.data])

  const [direction, setDirection] = useState<TransferDirection>(target.direction === "export" ? "export" : "import")
  const { conflict, setConflict, onEdit } = useConflictChoice()
  const [busy, setBusy] = useState(false)

  const scope = target.scope
  const deckCount = scope?.deckIds.length ?? 0
  const folderIds = scope?.folderIds ?? []
  const hasFolders = folderIds.length > 0
  const available = useMemo(() => exportFormats(formatList, deckCount, hasFolders), [formatList, deckCount, hasFolders])

  const [exportFormat, setExportFormat] = useExportFormat(available)

  useFormatsErrorToast(formats)

  const imports = useLibraryImport({ context: "decks", t, onEdit })
  const conflicts = importConflicts(imports, new Set())
  const collisions = conflicts.count
  const policy = collisions > 0 ? conflict : "KeepBoth"
  useResetConflict(collisions, setConflict)
  const replacing = policy === "Replace"
  const locked = busy
  const dropCount = useFileDropCount(direction === "import", locked, (data) =>
    imports.add(Array.from(data.files, (file) => ({ file, path: "" }))),
  )

  useDroppedFiles(target.dropped, true, (files) => imports.add(files.map((file) => ({ file, path: "" }))))

  const itemPhrase = useItemPhrase("Flashcards")
  const ready = imports.rows.filter((row) => row.status === "ready").length

  const doImport = async () => {
    if (busy) return
    setBusy(true)
    const outcomes = await imports.importAll({
      policy,
      folderId: target.destination?.folderId ?? null,
      // Notes never reach this dialog's queue.
      runNotes: () => Promise.reject(new Error("notes are not imported from flashcards")),
    })
    await refreshAfterImport(client, outcomes)
    setBusy(false)
    const { told, open } = announceLibraryImport(t, outcomes)
    if (!told) return
    onClose()
    if (open) navigate("notes", open)
  }

  const selectedExtension = available.find((format) => format.formatId === exportFormat)?.extensions[0] ?? ""

  const doExport = async () => {
    if (!exportFormat || !scope || scope.deckIds.length === 0 || busy) return

    setBusy(true)
    try {
      const outcome = await runExport(
        {
          formatId: exportFormat,
          deckIds: scope.deckIds,
          folderIds,
          kind: exportKind(scope.wholeCollection),
        },
        {
          ...exportSaveOptions(common),
          fileName: exportFileName(
            (hasFolders ? folderIds.length === 1 : scope.deckIds.length === 1) ? scope.label : null,
            "flashcards",
            selectedExtension,
          ),
        },
      )
      const told = announceExport(outcome, {
        title: common("ExportCompleteTitle"),
        downloaded: common("TransferExportFinished"),
      })
      // Closing after a dismissed chooser would read as done for a file that does not exist.
      if (!told) return

      onClose()
    } catch (error) {
      toast.warning(common("ExportFailedTitle"), {
        description: describeError(t, error) ?? common("TransferExportFailed"),
      })
    } finally {
      setBusy(false)
    }
  }

  const importing = direction === "import"
  const emptyScope = !scope || scope.deckIds.length === 0
  const confirmEnabled = importing ? ready > 0 && !imports.uploading && !busy : !emptyScope && exportFormat !== null && !busy

  const confirm = () => void (importing ? doImport() : doExport())

  const confirmLabel = !importing
    ? common("TransferExportTab")
    : imports.rowProgress
      ? t("NotesEditor", "DatabaseCsvImporting", { done: imports.rowProgress.done, total: imports.rowProgress.total })
      : imports.progress
        ? importingLabel(t, imports.progress)
        : replacing
          ? replaceLabel(t, collisions, ready - conflicts.rows)
          : ready === 0
            ? fc("Import")
            : common("TransferImportButtonFormat", { 0: tPlural(t, "Common", "ImportFiles", ready) })
  const discards = replacing && !imports.progress ? conflicts.discards : 0
  const replaceNote = discards > 0 ? common("TransferEvidenceReplaceDiscardsFormat", { 0: discards }) : null

  const picker = useImportPicker({ extensions: acceptedExtensions("decks"), onAdd: imports.add })
  const options = available.map((format) => {
    const keys = FORMAT_KEYS[format.formatId]
    return {
      formatId: format.formatId,
      label: keys ? common(keys.label) : format.displayName,
      caption: keys ? common(keys.caption) : "",
      extension: format.extensions[0] ?? "",
    }
  })
  const named = scope ? (hasFolders ? folderIds.length === 1 : scope.deckIds.length === 1) : false
  const contents = scope ? (named ? scope.label : itemPhrase(scope.deckIds.length)) : ""

  return (
    <TransferShell
      direction={direction}
      both={target.direction === "both"}
      onDirection={setDirection}
      subtitle={importing && target.destination ? common("TransferToFormat", { 0: target.destination.label }) : undefined}
      busy={busy}
      confirmLabel={confirmLabel}
      confirmEnabled={confirmEnabled}
      confirmClassName={importing && replacing ? REPLACE_BUTTON_CLASS : undefined}
      leading={
        importing && imports.rows.length > 0 ? (
          <AddButton disabled={locked} folders={false} onFiles={picker.browse} onFolder={picker.browseFolder} />
        ) : null
      }
      onConfirm={confirm}
      onClose={onClose}
    >
      {importing ? (
        <>
          {picker.inputs}
          <ImportList
            imports={imports}
            locked={locked}
            dropCount={dropCount}
            marked={(row) => (conflicts.inLibrary.has(row.key) ? common("TransferInYourLibrary") : null)}
            onBrowse={picker.browse}
            conflict={
              collisions > 0 && !imports.progress ? (
                <ConflictRow policy={policy} onPolicy={setConflict} disabled={busy} note={replaceNote} />
              ) : null
            }
          />
        </>
      ) : emptyScope ? (
        <p className="py-6 text-center text-body-extra-small text-text-tertiary">{fc("ExportFlashcardsNoDecksMessage")}</p>
      ) : (
        <ExportFormatList
          groupLabel={common("TransferFormatGroupLabel")}
          contents={contents}
          formats={options}
          selected={exportFormat}
          busy={busy}
          unavailable={fc("ExportFormatUnavailableMessage")}
          onSelect={setExportFormat}
        />
      )}
    </TransferShell>
  )
}
