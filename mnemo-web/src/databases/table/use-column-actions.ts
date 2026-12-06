/** The writes a table header makes, each one call to the host with the view and schema it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import type { EditDatabasePropertyDto } from "@/api/types"
import { useT } from "@/i18n/useT"

import {
  invalidateDatabase,
  useAddDatabaseProperty,
  useAddViewSort,
  useDeleteDatabaseProperty,
  useEditDatabaseProperty,
  useEditDatabaseView,
  useEditViewSort,
} from "../api"
import { decodeSchema, liveProperties, propertyById, type DatabaseSchema, type Property, type View } from "../model/schema"
import { clampWidth, insertId, moveAfter, moveId, sortOn, visibleIdsOf, type InsertPlace } from "./column-edits"
import { defaultStatusOptions, hasLiveOptions } from "./status-options"
import { isRecord, patchCachedView } from "./view-cache"

export interface ColumnActions {
  rename: (propertyId: string, name: string) => void
  changeType: (propertyId: string, type: string) => void
  sort: (propertyId: string, direction: "asc" | "desc") => void
  /** Groups by the property, or lifts the grouping when the view already groups by it. */
  group: (property: Property) => void
  /** A null calculation clears the footer cell. */
  calculate: (propertyId: string, calcId: string | null) => void
  hide: (propertyId: string) => void
  show: (propertyId: string) => void
  insert: (place: InsertPlace, name: string, type: string) => void
  /** Marks the property deleted. Edit properties lists it until it is deleted for good. */
  remove: (propertyId: string) => void
  restore: (propertyId: string) => void
  removeForGood: (propertyId: string) => void
  /** `onSettled` runs when the host has answered, whether or not it took the width. */
  resize: (propertyId: string, width: number, onSettled?: () => void) => void
  reorder: (propertyId: string, to: number) => void
  setShowIcon: (on: boolean) => void
  /** Changes the property's settings: number and date formats, decimals, the default status. */
  settings: (propertyId: string, change: Pick<EditDatabasePropertyDto, "set" | "clear">) => void
}

/** Null until the schema and a view are there to write against. */
export function useColumnActions(databaseId: string, schema: DatabaseSchema | undefined, view: View | undefined): ColumnActions | null {
  const t = useT()
  const client = useQueryClient()
  const editProperty = useEditDatabaseProperty().mutate
  const editView = useEditDatabaseView(databaseId).mutate
  const addProperty = useAddDatabaseProperty().mutateAsync
  const deleteProperty = useDeleteDatabaseProperty().mutate
  const addSort = useAddViewSort(databaseId).mutate
  const editSort = useEditViewSort(databaseId).mutate

  return useMemo<ColumnActions | null>(() => {
    if (!schema || !view) return null
    const viewId = view.id
    const patch = (apply: (json: Record<string, unknown>) => Record<string, unknown>) => patchCachedView(client, databaseId, viewId, apply)
    const onError = () => void invalidateDatabase(client, databaseId)
    const setVisible = (visible: string[]) => {
      patch((json) => ({ ...json, visible }))
      editView({ databaseId, viewId, set: { visible } }, { onError })
    }
    // The list the view stores when it has one, which may name deleted or unreadable ids.
    const stored = (): string[] => (view.visible ? [...view.visible] : visibleIdsOf(view, schema))

    return {
      rename: (propertyId, name) => editProperty({ databaseId, propertyId, set: { name } }),
      changeType: (propertyId, type) => {
        const property = propertyById(schema, propertyId)
        const options = type === "status" && property && !hasLiveOptions(property) ? defaultStatusOptions(t) : undefined
        editProperty({ databaseId, propertyId, set: { type, ...(options ? { options } : {}) } })
      },
      sort: (propertyId, direction) => {
        const existing = sortOn(view, propertyId)
        if (!existing) addSort({ databaseId, viewId, propertyId, direction })
        else if (existing.direction !== direction) editSort({ databaseId, viewId, sortId: existing.id, set: { direction } })
      },
      group: (property) => {
        if (view.group?.propertyId === property.id) {
          editView({ databaseId, viewId, clear: ["group"] })
          return
        }
        const hideEmpty = view.group?.hideEmpty
        editView({ databaseId, viewId, set: { group: { propertyId: property.id, ...(hideEmpty === undefined ? {} : { hideEmpty }) } } })
      },
      calculate: (propertyId, calcId) => {
        if (calcId !== null) {
          editView({ databaseId, viewId, set: { calcs: { [propertyId]: calcId } } })
          return
        }
        // The calcs map merges, so a key leaves only by sending the others with a clear.
        const others = Object.fromEntries(Object.entries(view.calcs ?? {}).filter(([key]) => key !== propertyId))
        if (Object.keys(others).length === Object.keys(view.calcs ?? {}).length) return
        editView({ databaseId, viewId, clear: ["calcs"], ...(Object.keys(others).length > 0 ? { set: { calcs: others } } : {}) })
      },
      hide: (propertyId) => setVisible(stored().filter((id) => id !== propertyId)),
      show: (propertyId) => setVisible([...stored().filter((id) => id !== propertyId), propertyId]),
      insert: (place, name, type) => {
        const before = new Set(liveProperties(schema).map((property) => property.id))
        const shown = visibleIdsOf(view, schema)
        const atEnd = "afterPropertyId" in place && shown[shown.length - 1] === place.afterPropertyId
        addProperty({
          databaseId,
          name,
          type,
          viewId,
          ...("atStart" in place ? { atStart: true } : { afterPropertyId: place.afterPropertyId }),
          ...(type === "status" ? { options: defaultStatusOptions(t) } : {}),
        })
          .then((database) => {
            // A view without its own list shows the new column last; a place before that needs a list.
            if (view.visible !== undefined || atEnd || "atStart" in place) return
            const created = liveProperties(decodeSchema(database)).find((property) => !before.has(property.id))
            if (!created) return
            setVisible(insertId([...visibleIdsOf(view, schema), created.id], created.id, place))
          })
          .catch(() => undefined)
      },
      settings: (propertyId, change) => editProperty({ databaseId, propertyId, ...change }),
      remove: (propertyId) => editProperty({ databaseId, propertyId, set: { deleted: true } }),
      restore: (propertyId) => editProperty({ databaseId, propertyId, set: { deleted: false } }),
      removeForGood: (propertyId) => deleteProperty({ databaseId, propertyId }),
      resize: (propertyId, width, onSettled) => {
        const next = clampWidth(width)
        patch((json) => ({ ...json, widths: { ...(isRecord(json.widths) ? json.widths : {}), [propertyId]: next } }))
        editView({ databaseId, viewId, set: { widths: { [propertyId]: next } } }, { onSettled, onError })
      },
      reorder: (propertyId, to) => {
        const shown = moveId(visibleIdsOf(view, schema), propertyId, to)
        const at = shown.indexOf(propertyId)
        setVisible(view.visible ? moveAfter(stored(), propertyId, at > 0 ? shown[at - 1] : null) : shown)
      },
      setShowIcon: (on) => {
        patch((json) => ({ ...json, showIcon: on }))
        editView({ databaseId, viewId, set: { showIcon: on } }, { onError })
      },
    }
  }, [t, client, databaseId, schema, view, editProperty, editView, addProperty, deleteProperty, addSort, editSort])
}
