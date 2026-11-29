import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"

import { buildOcclusionUnits, type OcclusionDocument } from "../../facts/occlusion"
import { cardList, isExactlyOneGroup, type CardEntry } from "./cards"
import type { EditorAction } from "./keys"
import { handleKey } from "./keys"
import { perform } from "./perform"
import { docOf, zoomPercent, type EditorState } from "./state"
import { createEditorStore, type EditorEnv, type EditorStore } from "./store"

export interface OcclusionEditor {
  store: EditorStore
  state: EditorState
  document: OcclusionDocument
  cards: CardEntry[]
  selection: string[]
  // A loaded document can hold colliding keys. The editor never adds any.
  collisions: string[]
  selectionIsGroup: boolean
  canUndo: boolean
  canRedo: boolean
  zoomPercent: number | null
  perform: (action: EditorAction) => boolean
  onKeyDown: (event: KeyboardEvent) => boolean
}

export function useOcclusionEditor(initial: OcclusionDocument, env: EditorEnv = {}): OcclusionEditor {
  const latest = useRef(env)
  useLayoutEffect(() => {
    latest.current = env
  })

  const [store] = useState(() =>
    createEditorStore(initial, {
      random: env.random,
      now: env.now,
      onChange: (document) => latest.current.onChange?.(document),
      onRename: (id) => latest.current.onRename?.(id),
      onFull: () => latest.current.onFull?.(),
    }),
  )
  const state = useSyncExternalStore(store.subscribe, store.getState)
  const document = docOf(state)
  const cards = useMemo(() => cardList(document), [document])
  const collisions = useMemo(() => buildOcclusionUnits(document).collisions, [document])

  const run = useCallback((action: EditorAction) => perform(store, action), [store])
  const onKeyDown = useCallback((event: KeyboardEvent) => handleKey(event, run), [run])

  return {
    store,
    state,
    document,
    cards,
    selection: state.selection,
    collisions,
    selectionIsGroup: isExactlyOneGroup(document, state.selection),
    canUndo: state.history.past.length > 0,
    canRedo: state.history.future.length > 0,
    zoomPercent: zoomPercent(state),
    perform: run,
    onKeyDown,
  }
}
