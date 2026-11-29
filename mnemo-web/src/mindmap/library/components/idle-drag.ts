import type { TreeDrag } from "@/library/useLibraryDrag"

export const IDLE_DRAG: TreeDrag = {
  sourceKey: null,
  handle: null,
  target: null,
  ghostRef: { current: null },
  placeGhost: () => {},
  press: () => {},
  suppressClick: () => false,
}
