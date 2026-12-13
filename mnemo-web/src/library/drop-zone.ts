import { create } from "zustand"

export type DropZone = "trash" | "import"

interface DropZoneState {
  zone: DropZone | null
  over: boolean
  show: (zone: DropZone | null, over?: boolean) => void
}

// A store because the tree owns the drag and the foot of the sidebar draws the zone.
export const useDropZone = create<DropZoneState>((set) => ({
  zone: null,
  over: false,
  show: (zone, over = false) => set((state) => (state.zone === zone && state.over === over ? state : { zone, over })),
}))

export function overZone(zone: DropZone, point: { x: number; y: number }): boolean {
  const box = document.querySelector(`[data-drop-zone="${zone}"]`)?.getBoundingClientRect()
  return box !== undefined && point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom
}
