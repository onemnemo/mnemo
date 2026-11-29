import { create } from "zustand"

interface ShellState {
  sidebarCollapsed: boolean
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebar: () => void
}

const SIDEBAR_KEY = "mnemo.shell.sidebarCollapsed"

// Stored in local storage so the choice survives a restart.
function readCollapsed(): boolean {
  try {
    const raw = localStorage.getItem(SIDEBAR_KEY)
    return raw !== "false"
  } catch {
    return true
  }
}

function writeCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(SIDEBAR_KEY, String(collapsed))
  } catch {
    // Non-fatal so the choice still applies for this session.
  }
}

// The palette toggles the sidebar from outside the shell so it lives in a store.
export const useShellStore = create<ShellState>((set, get) => ({
  sidebarCollapsed: readCollapsed(),
  setSidebarCollapsed: (sidebarCollapsed) => {
    set({ sidebarCollapsed })
    writeCollapsed(sidebarCollapsed)
  },
  toggleSidebar: () => get().setSidebarCollapsed(!get().sidebarCollapsed),
}))
