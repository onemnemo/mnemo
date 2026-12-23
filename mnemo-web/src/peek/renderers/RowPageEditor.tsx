import "katex/dist/katex.min.css"
import "@/notes/editor/marks/inline-marks.css"
import "@/notes/page/notes-editor.css"
import "@/notes/proofing/proofing.css"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { describeError } from "@/api/error-copy"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { rowHintStyle } from "@/databases/row/row-hint"
import { useT } from "@/i18n/useT"
import { NoteEditableContext, NoteScrollerContext } from "@/lib/scroller-context"
import { useNoteChangeCommitter, useNoteContentCommitter } from "@/notes/api"
import { PasteProgressOverlay } from "@/notes/clipboard/PasteProgressOverlay"
import { restoreDeletedNote } from "@/notes/edit/restore-deleted-note"
import { useNoteLiveRefresh } from "@/notes/edit/useNoteLiveRefresh"
import { useNoteSession } from "@/notes/edit/useNoteSession"
import { useOpenNote } from "@/notes/edit/useOpenNote"
import { useReadOnly } from "@/notes/edit/useReadOnly"
import { useReloadAfterImport } from "@/notes/edit/useReloadAfterImport"
import { useSpellcheck } from "@/notes/edit/useSpellcheck"
import type { NoteEditState } from "@/notes/edit/build-edit-state"
import { CalloutIconPicker } from "@/notes/editor/chrome/CalloutIconPicker"
import { EditorContextMenu } from "@/notes/editor/chrome/EditorContextMenu"
import { createMarkdownSerializer } from "@/notes/editor/mapper/serialize-markdown"
import type { EditorServices } from "@/notes/editor/registry/types"
import { editorSchema } from "@/notes/editor/schema"
import { NodeViewPortals } from "@/notes/editor/view/NodeViewPortal"
import { createPortalRegistry } from "@/notes/editor/view/portal-registry"
import { useEquationAlign } from "@/notes/page/useEquationAlign"
import { useProofing } from "@/notes/proofing/useProofing"
import { createPersist } from "@/notes/save/persist"
import { useSaveShortcut } from "@/notes/save/useSaveShortcut"
import { SelectionBands } from "@/notes/selection/SelectionBands"
import { NoteRemoteBanner } from "@/notes/workspace/NoteRemoteBanner"
import { SaveStateIndicator } from "@/notes/workspace/SaveStateIndicator"
import { useSettingValue } from "@/settings/store"
import { toast } from "@/stores/toast"

import { closePeekForItem } from "../store"

/**
 * The body of a row's page, written in beside its database. It opens and saves the way the page does.
 * `readOnly` stands in for a page that cannot be edited here.
 */
export function RowPageEditor({ noteId, maxBlocks, readOnly }: { noteId: string; maxBlocks: number; readOnly: ReactNode }) {
  const t = useT()
  const { query, note, behind, loaded, openKey, remount, reload } = useOpenNote(noteId, "peek")

  // Only a 404 counts as gone so a dropped connection is never treated as a deletion.
  const gone = query.error?.status === 404
  useEffect(() => {
    if (gone) closePeekForItem("note", noteId)
  }, [gone, noteId])

  // The title and the values are up already, so a short wait for the rest shows nothing.
  if (query.isPending || behind) return null
  if (query.isError || !note || !loaded) {
    return (
      <EmptyState
        className="mt-10"
        icon="common/triangle-alert"
        title={t("Notes", "LoadFailedTitle")}
        description={t("Notes", "LoadFailedDescription")}
        action={
          <Button size="sm" variant="outline" onClick={() => void query.refetch()}>
            {t("Notes", "Retry")}
          </Button>
        }
      />
    )
  }
  if (!loaded.edit?.ok || loaded.edit.state.doc.childCount > maxBlocks) return readOnly

  return (
    <Editor
      key={openKey}
      noteId={noteId}
      sid={note.sid}
      ver={note.ver}
      edit={loaded.edit}
      services={loaded.services}
      onReload={reload}
      onRefetch={() => query.refetch()}
      onRemount={remount}
    />
  )
}

function Editor({
  noteId,
  sid,
  ver,
  edit,
  services,
  onReload,
  onRefetch,
  onRemount,
}: {
  noteId: string
  sid: string
  ver: number
  edit: Extract<NoteEditState, { ok: true }>
  services: Partial<EditorServices>
  onReload: () => void
  onRefetch: () => Promise<unknown>
  onRemount: () => void
}) {
  const t = useT()
  const client = useQueryClient()
  const { state, registry, mapper } = edit
  const root = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLElement | null>(null)
  const [, setScrollerFound] = useState(false)
  useEffect(() => {
    scroller.current = root.current?.closest<HTMLElement>("[data-peek-scroll]") ?? null
    setScrollerFound(true)
  }, [])

  // The editor's menus are drawn on the body, under the panel unless told otherwise.
  useEffect(() => {
    document.body.setAttribute("data-peek-editor", "")
    return () => document.body.removeAttribute("data-peek-editor")
  }, [])

  const commit = useNoteContentCommitter()
  const commitChange = useNoteChangeCommitter()
  const persist = useMemo(
    () => createPersist({ fromDoc: mapper.fromDoc, commit, commitChange, opened: { doc: state.doc, ver } }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [noteId],
  )
  const portals = useMemo(() => createPortalRegistry({ lazyRoot: () => scroller.current }), [])
  const viewServices = { ...services, portals }

  const { ref, saveState, view, save, status, keepMine } = useNoteSession({
    noteId,
    sid,
    ver,
    state,
    registry,
    persist,
    services: viewServices,
    place: "peek",
    // The panel keeps the keys, so Escape and the steps to the next row work until the text is clicked.
    focusOnOpen: false,
  })
  const live = useNoteLiveRefresh({
    noteId,
    status,
    save,
    activity: () => ({ focused: view?.hasFocus() ?? false, composing: view?.composing ?? false }),
    refetch: onRefetch,
    remount: onRemount,
  })
  const deleted = live.remote === "deleted"
  useReadOnly(view, deleted)
  useReloadAfterImport({ noteId, status, onRemount })
  useSaveShortcut(save)

  const autosave = useSettingValue("Editor.AutoSave", true)
  const proofing = useProofing({ view, registry, noteId })
  const { spellCheck, lang } = useSpellcheck(proofing.language)
  const equationAlign = useEquationAlign()

  const keepMineOnScreen = () =>
    void keepMine().then((result) => {
      if (result?.status === "saved") live.clear()
    })

  const copyText = async () => {
    if (!view) return
    const markdown = createMarkdownSerializer(registry, editorSchema().inline, { emptyParagraph: "blank" })
    try {
      await navigator.clipboard.writeText(markdown.document(view.state.doc))
      toast.success(t("NotesEditor", "CodeCopiedLabel"))
    } catch {
      toast.warning(t("Errors", "RequestFailed"))
    }
  }

  const restore = () => {
    restoreDeletedNote(client, noteId).then(
      (restored) => {
        if (!restored) {
          toast.warning(t("Notes", "NoteRestoreMissing"))
          return
        }
        // Unsaved text stays and saves normally now. A clean editor rebuilds on the restored note.
        if (status()?.dirty) {
          live.clear()
          save()
        } else {
          void onRefetch().then(onRemount)
        }
      },
      (error: unknown) => toast.warning(describeError(t, error) ?? t("Errors", "RequestFailed")),
    )
  }

  return (
    <div className="peek-doc peek-doc-edit" ref={root}>
      <NoteRemoteBanner remote={live.remote} onShowNewer={live.showNewer} onCopyText={() => void copyText()} onRestore={restore} />
      {deleted ? null : (
        <SaveStateIndicator state={saveState} autosave={autosave} onReload={onReload} onKeepMine={keepMineOnScreen} onSave={save} />
      )}
      <EditorContextMenu view={view} registry={registry} services={viewServices} proofing={proofing.actions}>
        <div
          ref={ref}
          className="notes-doc inline-marks"
          data-row-hint=""
          style={rowHintStyle(t("NotesEditor", "DatabaseRowEmptyPage"))}
          data-equation-align={equationAlign}
          lang={lang}
          spellCheck={spellCheck}
        />
      </EditorContextMenu>
      {view ? (
        <>
          <CalloutIconPicker view={view} registry={registry} />
          <SelectionBands view={view} registry={registry} scrollRef={scroller} />
        </>
      ) : null}
      <NoteScrollerContext value={scroller}>
        <NoteEditableContext value={!deleted}>
          <NodeViewPortals registry={portals} />
        </NoteEditableContext>
      </NoteScrollerContext>
      <PasteProgressOverlay />
    </div>
  )
}
