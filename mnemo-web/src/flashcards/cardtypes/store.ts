import { create } from "zustand"

interface CardTypeManagerState {
  open: boolean
  initialTypeId: string | null
  show: (typeId?: string | null) => void
  close: () => void
}

export const useCardTypeManager = create<CardTypeManagerState>((set) => ({
  open: false,
  initialTypeId: null,
  show: (typeId = null) => set({ open: true, initialTypeId: typeId }),
  close: () => set({ open: false, initialTypeId: null }),
}))
