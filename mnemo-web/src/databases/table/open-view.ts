/** Which view of a database was open last, kept on this device so a reload shows it again. */

import { orderedViews, type DatabaseSchema } from "../model/schema"

const PREFIX = "mnemo.database-view."

export function readOpenView(databaseId: string): string | null {
  try {
    return localStorage.getItem(PREFIX + databaseId)
  } catch {
    return null
  }
}

/** The view that was open last, where a property added on a row's page shows, as it would had it been added there. */
export function lastViewId(databaseId: string, schema: DatabaseSchema): string | undefined {
  const views = orderedViews(schema)
  const last = readOpenView(databaseId)
  return (views.find((view) => view.id === last) ?? views[0])?.id
}

export function writeOpenView(databaseId: string, viewId: string): void {
  try {
    localStorage.setItem(PREFIX + databaseId, viewId)
  } catch {
    // Storage that is full or blocked opens the first view next time.
  }
}
