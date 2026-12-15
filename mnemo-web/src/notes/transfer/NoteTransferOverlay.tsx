import { useMemo, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { describeError } from "@/api/error-copy"
import { announceExport, exportFileName, exportSaveOptions } from "@/api/export-file"
import { navigate } from "@/app/router"
import {
  canImport,
  importExtensions,
  importingLabel,
  isImportable,
  packageCollidingKeys,
  packageCollisions,
  packageTooNew,
  replaceDiscards,
  replaceLabel,
  replaceWarning,
  readyOutside,
  REPLACE_BUTTON_CLASS,
} from "@/components/transfer/import-queue"
import { ImportPanel } from "@/components/transfer/ImportPanel"
import { ConflictRow } from "@/components/transfer/ImportStatus"
import { ExportFormatList } from "@/components/transfer/ExportFormatList"
import { TransferShell, type TransferDirection } from "@/components/transfer/TransferShell"
import { AddButton } from "@/components/transfer/AddButton"
import { useImportPicker } from "@/components/transfer/useImportPicker"
import { useDroppedFiles } from "@/components/transfer/useDroppedFiles"
import { announceImport, useImportQueue } from "@/components/transfer/useImportQueue"
import { dropRoots, pickedFolder, walkDrop } from "@/components/transfer/folder-walk"
import type { PickedFile } from "@/components/transfer/import-queue"
import { useConflictChoice, useExportFormat, useFormatsErrorToast, useItemPhrase, useResetConflict } from "@/components/transfer/useTransferDialog"
import { Button } from "@/components/ui/button"
import { openCsvImport } from "@/databases/import/store"
import { useT } from "@/i18n/useT"
import { invalidateLibrary } from "@/library/keys"
import { useFileDropCount } from "@/lib/useFileDrop"
import { refreshNotesAfterImport, useNoteFoldersQuery, useNotesQuery } from "@/notes/api"
import { getSettingValue } from "@/settings/store"
import { toast } from "@/stores/toast"

import {
  discardNoteUpload,
  runNoteExport,
  runNoteImport,
  uploadNoteImage,
  uploadNoteTransferFile,
  useNoteTransferFormatsQuery,
} from "./api"
import { useNoteTransfer, type NoteTransferTarget } from "./store"
import { exportFormats, markdownCollisions, queuedFromUpload, readyNoteCount, type QueuedFile } from "./transfer"
import { addVaultImages, stageVaultImages } from "./vault-images"

const NOTE_FORMAT_CAPTIONS: Record<string, string> = {
  "notes.markdown": "TransferFormatCaptionMarkdown",
  "notes.mnemo": "TransferFormatCaptionMnemo",
}

export function NoteTransferOverlay() {
  const target = useNoteTransfer((state) => state.target)
  const close = useNoteTransfer((state) => state.close)

  if (!target) return null
  return <NoteTransfer target={target} onClose={close} />
}

function NoteTransfer({ target, onClose }: { target: NoteTransferTarget; onClose: () => void }) {
  const t = useT()
  const nt = (key: string, params?: Record<string, string | number>) => t("Notes", key, params)
  const common = (key: string, params?: Record<string, string | number>) => t("Common", key, params)

  const client = useQueryClient()
  const formats = useNoteTransferFormatsQuery(true)
  const formatList = useMemo(() => formats.data ?? [], [formats.data])

  const [direction, setDirection] = useState<TransferDirection>(target.direction === "export" ? "export" : "import")
  const { conflict, setConflict, onEdit } = useConflictChoice()
  const [busy, setBusy] = useState(false)
  const [walking, setWalking] = useState(false)
  const [reading, setReading] = useState(false)

  const scope = target.scope
  const noteCount = scope?.noteIds.length ?? 0
  const folderIds = scope?.folderIds ?? []
  const hasFolders = folderIds.length > 0
  const destination = target.destination ?? null
  const available = useMemo(() => exportFormats(formatList, noteCount, hasFolders), [formatList, noteCount, hasFolders])

  const [exportFormat, setExportFormat] = useExportFormat(available)

  const formatsReady = formats.isSuccess
  useFormatsErrorToast(formats)

  const imports = useImportQueue({
    upload: uploadNoteTransferFile,
    discard: discardNoteUpload,
    toRow: queuedFromUpload,
    accepts: (name) => isImportable(name, formatList),
    failureNote: (error, name) => describeError(t, error) ?? common("TransferUnreadableFile", { 0: name }),
    onEdit,
  })
  const queue = imports.queue
  const notes = useNotesQuery()
  const folders = useNoteFoldersQuery()
  const inLibrary = packageCollidingKeys(queue, "notes")
  const titleTaken = markdownCollisions(queue, notes.data ?? [], folders.data ?? [], destination?.folderId ?? null)
  const collisions = packageCollisions(queue, "notes") + titleTaken.size
  const colliding = new Set([...inLibrary, ...titleTaken])
  const policy = collisions > 0 ? conflict : "KeepBoth"
  useResetConflict(collisions, setConflict)
  const replacing = policy === "Replace"
  const locked = busy || walking || !formatsReady
  const accepts = (name: string) => isImportable(name, formatList)

  const vaultImages = useRef(new Map<string, File>())
  // Kept so only the images a note names are uploaded.
  const vaultNotes = useRef(new Map<string, File>())
  const addWalked = (walk: (images: PickedFile[]) => Promise<PickedFile[]>) => {
    setWalking(true)
    const hint = window.setTimeout(() => setReading(true), 300)
    const images: PickedFile[] = []
    const add = (picked: PickedFile[]) => {
      addVaultImages(vaultImages.current, images)
      for (const { file, path } of picked) vaultNotes.current.set(`${path}/${file.name}`, file)
      imports.add(picked)
    }
    void walk(images).then(add).finally(() => {
      window.clearTimeout(hint)
      setWalking(false)
      setReading(false)
    })
  }
  const dropCount = useFileDropCount(direction === "import", locked, (data) => {
    // The entries are only handed out while the drop event is live.
    const roots = dropRoots(data)
    addWalked((images) => walkDrop(roots, accepts, images))
  })

  useDroppedFiles(target.dropped, formatsReady, (roots) => addWalked((images) => walkDrop(roots, accepts, images)))

  const count = readyNoteCount(queue)
  const itemPhrase = useItemPhrase("Notes")

  const describeRow = (file: QueuedFile) =>
    [
      file.formatName,
      typeof file.noteCount === "number" ? itemPhrase(file.noteCount) : null,
      inLibrary.has(file.key) ? common("TransferInYourLibrary") : titleTaken.has(file.key) ? common("TransferAlreadyExists") : null,
    ]
      .filter(Boolean)
      .join(" · ")

  const doImport = async () => {
    if (busy) return
    setBusy(true)
    const targetFolderId = destination?.folderId ?? null
    const folderNotes = queue.flatMap((row) =>
      row.status === "ready" && row.path
        ? [{ path: row.path, file: vaultNotes.current.get(`${row.path}/${row.name}`) }]
        : [],
    )
    // Staged once and shared by every batch.
    let staging: Promise<Record<string, string>> | undefined
    const outcome = await imports.importReady(async (rows) => {
      const paths = rows.flatMap((row) => (row.path ? [[row.uploadId!, row.path] as const] : []))
      staging ??= stageVaultImages(vaultImages.current, folderNotes, uploadNoteImage)
      const images = await staging
      return runNoteImport({
        uploadIds: rows.map((row) => row.uploadId!),
        conflictPolicy: policy,
        targetFolderId,
        folderPaths: paths.length > 0 ? Object.fromEntries(paths) : undefined,
        images: Object.keys(images).length > 0 ? images : undefined,
      })
    })
    if (staging) void staging.then((images) => Object.keys(images).forEach((id) => void discardNoteUpload(id)))
    await refreshNotesAfterImport(client)
    invalidateLibrary(client)
    setBusy(false)
    if (!announceImport(t, outcome, (result) => itemPhrase(result.importedNotes))) return
    onClose()
    // A batch may arrive in parts so only one note across them opens.
    const total = outcome.results.reduce((sum, result) => sum + result.importedNotes, 0)
    const opened = outcome.results.flatMap((result) => (result.openNoteId ? [result.openNoteId] : []))
    if (total === 1 && opened.length === 1) navigate("notes", opened[0])
  }

  const selectedExtension = available.find((format) => format.formatId === exportFormat)?.extensions[0] ?? ""
  const named = scope ? (hasFolders ? folderIds.length === 1 : scope.noteIds.length === 1) : false

  const doExport = async () => {
    if (!exportFormat || !scope || scope.noteIds.length === 0 || busy) return

    setBusy(true)
    try {
      const outcome = await runNoteExport({ formatId: exportFormat, noteIds: scope.noteIds, folderIds }, {
        ...exportSaveOptions(common),
        fileName: exportFileName(named ? (scope.fileName ?? scope.label) : null, "notes", selectedExtension),
      })
      const told = announceExport(outcome, {
        title: common("ExportCompleteTitle"),
        downloaded: common("TransferExportFinished"),
      })
      // A dismissed chooser must leave the dialog open or it would read as done for a missing file.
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
  const emptyScope = !scope || scope.noteIds.length === 0
  const replaceNote =
    replacing && !imports.progress
      ? replaceWarning(t, replaceDiscards(queue, "notes") > 0, titleTaken.size > 0)
      : null
  const confirmEnabled = importing ? canImport(queue) && !busy && !walking : !emptyScope && exportFormat !== null && !busy

  const confirm = () => void (importing ? doImport() : doExport())

  const confirmLabel = !importing
    ? common("TransferExportTab")
    : imports.progress
      ? importingLabel(t, imports.progress)
      : replacing
        ? replaceLabel(t, collisions, readyOutside(queue, colliding))
        : count === null
          ? nt("Import")
          : common("TransferImportButtonFormat", { 0: itemPhrase(count) })

  const picker = useImportPicker({
    extensions: importExtensions(formatList),
    onAdd: imports.add,
    onPickFolder: (files) => addWalked((images) => Promise.resolve(pickedFolder(files, accepts, images))),
  })
  const options = available.map((format) => ({
    formatId: format.formatId,
    label: format.displayName,
    caption: NOTE_FORMAT_CAPTIONS[format.formatId] ? common(NOTE_FORMAT_CAPTIONS[format.formatId]) : "",
    extension: format.extensions[0] ?? "",
  }))
  const contents = scope ? (named ? scope.label : itemPhrase(scope.noteIds.length)) : ""

  return (
    <TransferShell
      direction={direction}
      both={target.direction === "both"}
      onDirection={setDirection}
      subtitle={importing ? common("TransferToFormat", { 0: destination?.label ?? nt("MyNotes") }) : undefined}
      busy={busy}
      confirmLabel={confirmLabel}
      confirmEnabled={confirmEnabled}
      confirmClassName={importing && replacing ? REPLACE_BUTTON_CLASS : undefined}
      leading={
        importing ? (
          <AddButton disabled={locked} folders onFiles={picker.browse} onFolder={picker.browseFolder} />
        ) : null
      }
      onConfirm={confirm}
      onClose={onClose}
    >
      {importing ? (
        <>
          {picker.inputs}
          <ImportPanel
            queue={queue}
            describe={describeRow}
            warning={(file) => (packageTooNew(file, "notes") ? common("TransferEvidenceTooNew") : null)}
            refused={imports.refused}
            overflow={imports.overflow}
            empty={imports.empty}
            locked={locked}
            dropCount={dropCount}
            reading={reading}
            folders
            onBrowse={picker.browse}
            onRemove={(key) => !busy && imports.remove(key)}
            conflict={
              collisions > 0 && !imports.progress ? (
                <ConflictRow policy={policy} onPolicy={setConflict} disabled={busy} note={replaceNote} />
              ) : null
            }
          />
          {getSettingValue("App.DeveloperMode", false) && !busy ? (
            <div className="-mt-3 flex items-center justify-between gap-3 px-6 pb-3 text-[12.5px] text-ink-3">
              <span>{t("NotesEditor", "DatabaseCsvHint")}</span>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  onClose()
                  openCsvImport(destination?.folderId ?? null)
                }}
              >
                {t("NotesEditor", "DatabaseCsvImportAction")}
              </Button>
            </div>
          ) : null}
        </>
      ) : emptyScope ? (
        <p className="py-6 text-center text-body-extra-small text-text-tertiary">{nt("ExportNoNotesMessage")}</p>
      ) : (
        <ExportFormatList
          groupLabel={common("TransferFormatGroupLabel")}
          contents={contents}
          formats={options}
          selected={exportFormat}
          busy={busy}
          unavailable={nt("ExportFormatUnavailableMessage")}
          onSelect={setExportFormat}
        />
      )}
    </TransferShell>
  )
}
