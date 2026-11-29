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

// Switching notes remounts the view because the key is the note id.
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
  services?: Partial<EditorServices>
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

  // Text stays selectable without contenteditable.
  return (
    <>
      <div ref={ref} className="notes-doc inline-marks" data-equation-align={equationAlign} data-selectable />
      <NodeViewPortals registry={portals} />
    </>
  )
}
