/** Which groups are collapsed, kept on this device so a reload shows them as they were left. */

const PREFIX = "mnemo.database-collapsed."

/** Entries are `<viewId>:<groupKey>`. */
export function readCollapsed(databaseId: string): ReadonlySet<string> {
  try {
    const raw = localStorage.getItem(PREFIX + databaseId)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    return new Set(Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [])
  } catch {
    return new Set()
  }
}

export function writeCollapsed(databaseId: string, collapsed: ReadonlySet<string>): void {
  try {
    if (collapsed.size === 0) localStorage.removeItem(PREFIX + databaseId)
    else localStorage.setItem(PREFIX + databaseId, JSON.stringify([...collapsed]))
  } catch {
    // Storage that is full or blocked leaves the groups open next time.
  }
}
