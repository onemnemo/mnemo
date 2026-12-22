import type { NoteSummaryDto } from "@/api/types"
import type { DatabasePlaces } from "@/databases/places"

const SAME_MOMENT = 1000

/** A database row nobody has changed since it was made, as every row of an import is. */
function isUntouchedRow(note: NoteSummaryDto): boolean {
  return Date.parse(note.modifiedAt) - Date.parse(note.createdAt) < SAME_MOMENT
}

/** Whether a list of recent notes shows this one. A database row has to have a name and an edit of its own. */
export function listsRow(note: NoteSummaryDto, places: DatabasePlaces): boolean {
  if (!note.databaseId) return true
  return note.title.trim() !== "" && !isUntouchedRow(note) && !places.hides(note)
}
