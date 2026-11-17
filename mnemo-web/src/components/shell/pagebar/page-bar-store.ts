import { create } from "zustand"

export type Slot = "meta" | "actions"

interface SlotState {
  meta: HTMLElement | null
  actions: HTMLElement | null
  setSlot: (slot: Slot, element: HTMLElement | null) => void
}

/** The page bar's two slots, registered by the bar so a page can draw into them. */
export const usePageBarSlots = create<SlotState>((set) => ({
  meta: null,
  actions: null,
  setSlot: (slot, element) => set({ [slot]: element }),
}))
