import { create } from "zustand"

import type { ConnectionStatus } from "./types"

interface EventStreamState {
  status: ConnectionStatus
  setStatus: (status: ConnectionStatus) => void
}

export const useEventStreamStore = create<EventStreamState>((set) => ({
  status: "connecting",
  setStatus: (status) => set({ status }),
}))
