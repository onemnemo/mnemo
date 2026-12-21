/** Property writes that need no view. The table header and the row page share them. */

import { useMemo } from "react"

import type { EditDatabasePropertyDto } from "@/api/types"
import { useT } from "@/i18n/useT"

import { useDuplicateDatabaseProperty, useEditDatabaseProperty } from "../api"
import { liveProperties, propertyById, type DatabaseSchema } from "../model/schema"
import { copyName, propertyLabel } from "./column-edits"
import { defaultStatusOptions, hasLiveOptions } from "./status-options"

export interface PropertyActions {
  rename: (propertyId: string, name: string) => void
  changeType: (propertyId: string, type: string) => void
  /** Changes settings such as the description, number and date formats, decimals and default status. */
  settings: (propertyId: string, change: Pick<EditDatabasePropertyDto, "set" | "clear">) => void
  /** Copies the property and its values. Like a new property, the copy is shown in one view only. */
  duplicate: (propertyId: string, viewId: string | undefined) => void
  /** Marks the property deleted. Edit properties lists it until it is deleted for good. */
  remove: (propertyId: string) => void
}

export function usePropertyActions(databaseId: string, schema: DatabaseSchema | undefined): PropertyActions {
  const t = useT()
  const editProperty = useEditDatabaseProperty().mutate
  const duplicateProperty = useDuplicateDatabaseProperty().mutate

  return useMemo<PropertyActions>(
    () => ({
      rename: (propertyId, name) => editProperty({ databaseId, propertyId, set: { name } }),
      changeType: (propertyId, type) => {
        const property = schema && propertyById(schema, propertyId)
        const options = type === "status" && property && !hasLiveOptions(property) ? defaultStatusOptions(t) : undefined
        editProperty({ databaseId, propertyId, set: { type, ...(options ? { options } : {}) } })
      },
      settings: (propertyId, change) => editProperty({ databaseId, propertyId, ...change }),
      duplicate: (propertyId, viewId) => {
        const property = schema && propertyById(schema, propertyId)
        if (!property) return
        const labels = liveProperties(schema).map((other) => propertyLabel(other, t))
        duplicateProperty({ databaseId, propertyId, name: copyName(propertyLabel(property, t), labels), viewId })
      },
      remove: (propertyId) => editProperty({ databaseId, propertyId, set: { deleted: true } }),
    }),
    [t, databaseId, schema, editProperty, duplicateProperty],
  )
}
