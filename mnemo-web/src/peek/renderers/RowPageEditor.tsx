import "katex/dist/katex.min.css"
import "@/notes/editor/marks/inline-marks.css"
import "@/notes/page/notes-editor.css"
import "@/notes/proofing/proofing.css"

import { useEffect, useRef, useState, type ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { rowHintStyle } from "@/databases/row/row-hint"
import { useT } from "@/i18n/useT"
import { NoteEditableContext, NoteScrollerContext } from "@/lib/scroller-context"
import { PasteProgressOverlay } from "@/notes/clipboard/PasteProgressOverlay"
import { useNoteEditor, type NoteEditorSource } from "@/notes/edit/useNoteEditor"
import { useOpenNote } from "@/notes/edit/useOpenNote"
import { useSpellcheck } from "@/notes/edit/useSpellcheck"
import { CalloutIconPicker } from "@/notes/editor/chrome/CalloutIconPicker"
import { EditorContextMenu } from "@/notes/editor/chrome/EditorContextMenu"
import { NodeViewPortals } from "@/notes/editor/view/NodeViewPortal"
import { useEquationAlign } from "@/notes/page/useEquationAlign"
import { useProofing } from "@/notes/proofing/useProofing"
import { SelectionBands } from "@/notes/selection/SelectionBands"
import { NoteRemoteBanner } from "@/notes/workspace/NoteRemoteBanner"
import { SaveStateIndicator } from "@/notes/workspace/SaveStateIndicator"

import { closePeekForItem } from "../store"

/**
 * The body of a row's page, edited beside its database. It opens and saves the same way the page does. `readOnly`
 * is for a page that cannot be edited here.
 */
export function RowPageEditor({ noteId, maxBlocks, readOnly }: { noteId: string; maxBlocks: number; readOnly: ReactNode }) {
  const t = useT()
  const { query, note, behind, loaded, openKey, gone, remount, reload, readAgain } = useOpenNote(noteId, "peek")
  const edit = loaded?.edit?.ok && loaded.edit.state.doc.childCount <= maxBlocks ? loaded.edit : null

  // Only a 404 counts as gone so a dropped connection is never treated as a deletion. An open editor is kept
  // because it can hold text that is not saved yet.
  const missing = gone && !edit
  useEffect(() => {
    if (missing) closePeekForItem("note", noteId)
  }, [missing, noteId])

  // The title and the values are already shown. A short wait for the rest shows nothing.
  if (query.isPending || behind) return null
  if (!note || !loaded || (query.isError && !edit)) {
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
  if (!edit) return readOnly

  return (
    <Editor
      key={openKey}
      noteId={noteId}
      sid={note.sid}
      ver={note.ver}
      state={edit.state}
      registry={edit.registry}
      mapper={edit.mapper}
      services={loaded.services}
      onReload={reload}
      onRefetch={readAgain}
      onRemount={remount}
      gone={gone}
      onGone={() => closePeekForItem("note", noteId)}
    />
  )
}

function Editor({ onReload, ...editor }: NoteEditorSource & { onReload: () => void }) {
  const t = useT()
  const { noteId, registry } = editor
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

  const { ref, view, portals, viewServices, saveState, autosave, save, remote, deleted, showNewer, keepMine, copyText, restore } = useNoteEditor(editor, {
    place: "peek",
    // Focus stays on the panel so Escape and the steps to the next row work until the text is clicked.
    focusOnOpen: false,
    scroller: () => scroller.current,
  })
  const proofing = useProofing({ view, registry, noteId })
  const { spellCheck, lang } = useSpellcheck(proofing.language)
  const equationAlign = useEquationAlign()

  return (
    <div className="peek-doc peek-doc-edit" ref={root}>
      <NoteRemoteBanner remote={remote} onShowNewer={showNewer} onCopyText={copyText} onRestore={restore} />
      {deleted ? null : (
        <SaveStateIndicator state={saveState} autosave={autosave} onReload={onReload} onKeepMine={keepMine} onSave={save} />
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
