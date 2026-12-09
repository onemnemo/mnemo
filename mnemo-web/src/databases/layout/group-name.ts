/** The name of a group as plain text. Pure. */

import type { TranslateFn } from "@/i18n/types"

import type { Property } from "../model/schema"
import { propertyLabel } from "../table/column-edits"
import { optionOf } from "../table/option-tint"
import type { ViewGroupResult } from "../view/engine"

/** The name of a group as plain text, for a message that names it. */
export function groupLabelText(group: ViewGroupResult, property: Property | undefined, t: TranslateFn): string {
  if (group.key === "check:true" || group.key === "check:false") return t("NotesEditor", group.key === "check:true" ? "DatabaseChecked" : "DatabaseUnchecked")
  const option = group.key.startsWith("opt:") && property ? optionOf(property, group.key.slice(4)) : undefined
  if (option?.name) return option.name
  if (group.label !== undefined) return group.label
  if (group.key === "none" && property) return t("NotesEditor", "DatabaseGroupNoneNamed", { name: propertyLabel(property, t) })
  return t("NotesEditor", "DatabaseGroupNone")
}
