/** The last open view of each database, stored on this device. */

import { orderedViews, type DatabaseSchema } from "../model/schema"

const PREFIX = "mnemo.database-view."

export function readOpenView(databaseId: string): string | null {
  try {
    return localStorage.getItem(PREFIX + databaseId)
  } catch {
    return null
  }
}

/** The last open view. A property added on a row's page is shown in it. */
export function lastViewId(databaseId: string, schema: DatabaseSchema): string | undefined {
  const views = orderedViews(schema)
  const last = readOpenView(databaseId)
  return (views.find((view) => view.id === last) ?? views[0])?.id
}

export function writeOpenView(databaseId: string, viewId: string): void {
  try {
    localStorage.setItem(PREFIX + databaseId, viewId)
  } catch {
    // If storage is full or blocked, the first view opens next time.
  }
}
