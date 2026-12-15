
const PREFIX = "mnemo.database-view."

export function readOpenView(databaseId: string): string | null {
  try {
    return localStorage.getItem(PREFIX + databaseId)
  } catch {
    return null
  }
}

export function writeOpenView(databaseId: string, viewId: string): void {
  try {
    localStorage.setItem(PREFIX + databaseId, viewId)
  } catch {
    // If storage is full or blocked, the first view opens next time.
  }
}
