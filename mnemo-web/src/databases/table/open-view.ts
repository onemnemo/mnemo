/** Which view of a database was open last, kept on this device so a reload shows it again. */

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
    // Storage that is full or blocked opens the first view next time.
  }
}
