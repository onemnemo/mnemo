/** The writes a table header makes, each one call to the host with the view and schema it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"

import {
  useAddDatabaseProperty,
  useAddViewSort,
  useDeleteDatabaseProperty,
  useEditDatabaseProperty,
  useEditDatabaseView,
  useEditViewSort,
} from "../api"
import { type DatabaseSchema, type View } from "../model/schema"
import { clampWidth, moveAfter, moveId, sortOn, visibleIdsOf, type InsertPlace } from "./column-edits"
import { defaultStatusOptions } from "./status-options"
import { usePropertyActions, type PropertyActions } from "./use-property-actions"
import { isRecord, patchCachedView, writeViewFields } from "./view-cache"

export interface ColumnActions extends PropertyActions {
  sort: (propertyId: string, direction: "asc" | "desc") => void
  /** A null calculation clears the footer cell. */
  calculate: (propertyId: string, calcId: string | null) => void
  hide: (propertyId: string) => void
  show: (propertyId: string) => void
  insert: (place: InsertPlace, name: string, type: string) => void
  restore: (propertyId: string) => void
  removeForGood: (propertyId: string) => void
  /** Stores the width of every column given. */
  resize: (widths: Readonly<Record<string, number>>) => void
  /** Clears every stored width, so the columns share the room again. */
  resetWidths: () => void
  reorder: (propertyId: string, to: number) => void
  setShowIcon: (on: boolean) => void
}

/** Null until the schema and a view are there to write against. */
export function useColumnActions(databaseId: string, schema: DatabaseSchema | undefined, view: View | undefined): ColumnActions | null {
  const t = useT()
  const client = useQueryClient()
  const propertyActions = usePropertyActions(databaseId, schema)
  const editProperty = useEditDatabaseProperty().mutate
  const editView = useEditDatabaseView(databaseId).mutate
  const addProperty = useAddDatabaseProperty().mutate
  const deleteProperty = useDeleteDatabaseProperty().mutate
  const addSort = useAddViewSort(databaseId).mutate
  const editSort = useEditViewSort(databaseId).mutate

  return useMemo<ColumnActions | null>(() => {
    if (!schema || !view) return null
    const viewId = view.id
    const patch = (apply: (json: Record<string, unknown>) => Record<string, unknown>) => patchCachedView(client, databaseId, viewId, apply)
    const setVisible = (visible: string[]) => writeViewFields(client, editView, databaseId, viewId, { visible })
    // The list the view stores when it has one, which may name deleted or unreadable ids.
    const stored = (): string[] => (view.visible ? [...view.visible] : visibleIdsOf(view, schema))

    return {
      ...propertyActions,
      sort: (propertyId, direction) => {
        const existing = sortOn(view, propertyId)
        if (!existing) addSort({ databaseId, viewId, propertyId, direction })
        else if (existing.direction !== direction) editSort({ databaseId, viewId, sortId: existing.id, set: { direction } })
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
      insert: (place, name, type) =>
        addProperty({
          databaseId,
          name,
          type,
          viewId,
          ...("atStart" in place ? { atStart: true } : { afterPropertyId: place.afterPropertyId }),
          ...(type === "status" ? { options: defaultStatusOptions(t) } : {}),
        }),
      restore: (propertyId) => editProperty({ databaseId, propertyId, set: { deleted: false } }),
      removeForGood: (propertyId) => deleteProperty({ databaseId, propertyId }),
      resize: (widths) => {
        const next = Object.fromEntries(Object.entries(widths).map(([id, width]) => [id, clampWidth(width)]))
        patch((json) => ({ ...json, widths: { ...(isRecord(json.widths) ? json.widths : {}), ...next } }))
        editView({ databaseId, viewId, set: { widths: next } })
      },
      resetWidths: () => {
        patch(({ widths: _widths, ...json }) => json)
        editView({ databaseId, viewId, clear: ["widths"] })
      },
      reorder: (propertyId, to) => {
        const shown = moveId(visibleIdsOf(view, schema), propertyId, to)
        const at = shown.indexOf(propertyId)
        setVisible(view.visible ? moveAfter(stored(), propertyId, at > 0 ? shown[at - 1] : null) : shown)
      },
      setShowIcon: (on) => writeViewFields(client, editView, databaseId, viewId, { showIcon: on }),
    }
  }, [t, client, databaseId, schema, view, propertyActions, editProperty, editView, addProperty, deleteProperty, addSort, editSort])
}
