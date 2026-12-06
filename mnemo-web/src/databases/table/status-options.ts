/** The options a status column starts with. Pure. */

import type { NewDatabaseOptionDto } from "@/api/types"

import type { Property } from "../model/schema"

/** Named in the language in use, since they are stored as text. */
export function defaultStatusOptions(t: (namespace: string, key: string) => string): NewDatabaseOptionDto[] {
  return [
    { name: t("NotesEditor", "DatabaseStatusNotStarted"), group: "todo" },
    { name: t("NotesEditor", "DatabaseStatusInProgress"), color: "blue", group: "doing" },
    { name: t("NotesEditor", "DatabaseStatusDoneOption"), color: "green", group: "done" },
  ]
}

/** True when the property has a live option, so a change to status keeps what it has. */
export function hasLiveOptions(property: Property): boolean {
  return (property.config?.options ?? []).some((element) => element.kind === "item" && element.item.deleted !== true)
}
