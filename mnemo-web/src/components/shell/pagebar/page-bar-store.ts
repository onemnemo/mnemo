import { create } from "zustand"

export type Slot = "meta" | "actions"

interface SlotState {
  meta: HTMLElement | null
  actions: HTMLElement | null
  setSlot: (slot: Slot, element: HTMLElement | null) => void
}

export const usePageBarSlots = create<SlotState>((set) => ({
  meta: null,
  actions: null,
  setSlot: (slot, element) => set({ [slot]: element }),
}))
