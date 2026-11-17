import type { TreeDrag } from "@/library/useLibraryDrag"

/** A drag that never starts, for tests that only look at what a card draws. */
export const IDLE_DRAG: TreeDrag = {
  sourceKey: null,
  handle: null,
  target: null,
  ghostRef: { current: null },
  placeGhost: () => {},
  press: () => {},
  suppressClick: () => false,
}
