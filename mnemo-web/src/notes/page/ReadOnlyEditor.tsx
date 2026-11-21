import "katex/dist/katex.min.css"
import "../editor/marks/inline-marks.css"
import "./notes-editor.css"

import type { EditorState } from "prosemirror-state"

import { useEffect, useMemo, useRef } from "react"

import type { BlockRegistry } from "../editor/registry/build"
import type { EditorServices } from "../editor/registry/types"
import { useEquationAlign } from "./useEquationAlign"
import { useEditorView } from "../editor/view/useEditorView"
import { NodeViewPortals } from "../editor/view/NodeViewPortal"
import { createPortalRegistry } from "../editor/view/portal-registry"

/**
 * Renders one note's document, read-only.
 *
 * The whole load-and-quarantine decision has already been made by the caller,
 * this only mounts a state that is known good. `editable: false` keeps the caret
 * and contentEditable off; the DOM is produced by the same NodeViews an editable
 * mount would use, so this is the identical render, minus the ability to change
 * it. `key` is the note identity, so switching notes fully destroys and remounts
 * rather than swapping a document into a surviving view.
 *
 * KaTeX's stylesheet is imported here, at the first and only place an editor is
 * mounted, so the inline equation views render with their fonts.
 */
export function ReadOnlyEditor({
  noteId,
  state,
  registry,
  services,
  followState,
}: {
  noteId: string
  state: EditorState
  registry: BlockRegistry
  /** Asset resolution for image blocks; a preview without one shows their placeholders. */
  services?: Partial<EditorServices>
  /** Swap a new `state` document into the live view instead of remounting it. */
  followState?: boolean
}) {
  const portals = useMemo(() => createPortalRegistry(), [])
  const equationAlign = useEquationAlign()
  const { ref, handle } = useEditorView({
    key: noteId,
    state,
    registry,
    services: { ...services, portals },
    editable: false,
    reserveHeights: true,
  })
  const shown = useRef(state)
  useEffect(() => {
    if (!followState || !handle || shown.current === state) return
    shown.current = state
    const live = handle.state
    handle.apply(live.tr.replaceWith(0, live.doc.content.size, state.doc.content).setMeta("addToHistory", false))
  }, [followState, handle, state])

  // Read-only still means readable: opt the document out of the app-wide
  // user-select:none, which an editable mount gets for free via contenteditable.
  return (
    <>
      <div ref={ref} className="notes-doc inline-marks" data-equation-align={equationAlign} data-selectable />
      <NodeViewPortals registry={portals} />
    </>
  )
}
