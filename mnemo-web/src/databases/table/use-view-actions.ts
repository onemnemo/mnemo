/** The writes the filter bar, the sort popover and the settings list make, each one call to the host for the view it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import {
  invalidateDatabase,
  useAddDatabaseView,
  useAddViewFilter,
  useAddViewSort,
  useDeleteDatabaseView,
  useDeleteViewFilter,
  useDeleteViewSort,
  useDuplicateDatabaseView,
  useEditDatabaseView,
  useEditViewFilter,
  useEditViewSort,
  useMoveViewSort,
} from "../api"
import { decodeSchema, orderedViews, viewById, type DatabaseSchema, type Property, type View } from "../model/schema"
import type { Layout } from "../layout/layouts"
import { itemsOf, newFilterOf } from "./filter-model"
import { isRecord, patchCachedView } from "./view-cache"

export interface FilterChange {
  condition?: string
  /** Absent leaves the stored value; `clearValue` removes it. */
  value?: NonNullable<unknown>
  clearValue?: boolean
}

export interface ViewActions {
  /** The id of the filter the host created, or null when it did not. */
  addFilter: (property: Property) => Promise<string | null>
  editFilter: (filterId: string, change: FilterChange) => void
  deleteFilter: (filterId: string) => void
  /** True when the host took the sort. */
  addSort: (propertyId: string) => Promise<boolean>
  editSort: (sortId: string, set: { propertyId?: string; direction?: "asc" | "desc" }) => void
  /** Puts the sort right after `afterSortId`, or first when it is null. */
  moveSort: (sortId: string, afterSortId: string | null) => void
  deleteSort: (sortId: string) => void
  clearSorts: () => void
  /** One call removes every filter. */
  clearFilters: () => void
  setGroup: (propertyId: string | null) => void
  setHideEmpty: (on: boolean) => void
  setOpenIn: (openIn: "peek" | "page") => void
  /** A blank name is not stored. */
  rename: (name: string) => void
  setLayout: (layout: Layout) => void
  /** The id of the copy the host made, or null when it did not. */
  duplicate: () => Promise<string | null>
  remove: () => void
}

const hasId = (value: unknown, id: string) => isRecord(value) && value.id === id

/** Null while the table cannot be edited, so nothing in a read only view has a way to write. */
export function useViewActions(
  databaseId: string,
  schema: DatabaseSchema | undefined,
  view: View | undefined,
  editable: boolean,
): ViewActions | null {
  const client = useQueryClient()
  const addFilter = useAddViewFilter(databaseId).mutateAsync
  const editFilter = useEditViewFilter(databaseId).mutate
  const deleteFilter = useDeleteViewFilter(databaseId).mutate
  const addSort = useAddViewSort(databaseId).mutateAsync
  const editSort = useEditViewSort(databaseId).mutate
  const moveSort = useMoveViewSort(databaseId).mutate
  const deleteSort = useDeleteViewSort(databaseId).mutate
  const editView = useEditDatabaseView(databaseId).mutate
  const duplicate = useDuplicateDatabaseView(databaseId).mutateAsync
  const remove = useDeleteDatabaseView(databaseId).mutate

  return useMemo<ViewActions | null>(() => {
    if (!editable || !schema || !view) return null
    const viewId = view.id
    const onError = () => void invalidateDatabase(client, databaseId)
    const patch = (apply: (json: Record<string, unknown>) => Record<string, unknown>) => patchCachedView(client, databaseId, viewId, apply)
    const patchList = (key: "filters" | "sorts", apply: (list: unknown[]) => unknown[]) =>
      patch((json) => {
        const current: unknown = json[key]
        return { ...json, [key]: apply(Array.isArray(current) ? current : []) }
      })

    return {
      addFilter: async (property) => {
        const start = newFilterOf(property)
        if (!start) return null
        const before = new Set(itemsOf(view.filters).map((filter) => filter.id))
        try {
          const database = await addFilter({ databaseId, viewId, propertyId: property.id, ...start })
          const written = viewById(decodeSchema(database), viewId)
          return itemsOf(written?.filters).find((filter) => !before.has(filter.id))?.id ?? null
        } catch {
          return null
        }
      },
      editFilter: (filterId, change) => {
        patchList("filters", (list) =>
          list.map((item) => {
            if (!hasId(item, filterId) || !isRecord(item)) return item
            const next: Record<string, unknown> = { ...item }
            if (change.condition !== undefined) next.condition = change.condition
            if (change.clearValue) delete next.value
            else if (change.value !== undefined) next.value = change.value
            return next
          }),
        )
        editFilter(
          {
            databaseId,
            viewId,
            filterId,
            ...(change.condition !== undefined || change.value !== undefined
              ? { set: { ...(change.condition !== undefined ? { condition: change.condition } : {}), ...(change.value !== undefined ? { value: change.value } : {}) } }
              : {}),
            ...(change.clearValue ? { clear: ["value" as const] } : {}),
          },
          { onError },
        )
      },
      deleteFilter: (filterId) => {
        patchList("filters", (list) => list.filter((item) => !hasId(item, filterId)))
        deleteFilter({ databaseId, viewId, filterId }, { onError })
      },
      addSort: (propertyId) =>
        addSort({ databaseId, viewId, propertyId, direction: "asc" }).then(
          () => true,
          () => false,
        ),
      editSort: (sortId, set) => {
        patchList("sorts", (list) => list.map((item) => (hasId(item, sortId) && isRecord(item) ? { ...item, ...set } : item)))
        editSort({ databaseId, viewId, sortId, set }, { onError })
      },
      moveSort: (sortId, afterSortId) => {
        patchList("sorts", (list) => {
          const moved = list.find((item) => hasId(item, sortId))
          if (moved === undefined) return list
          const rest = list.filter((item) => item !== moved)
          const at = afterSortId === null ? -1 : rest.findIndex((item) => hasId(item, afterSortId))
          return [...rest.slice(0, at + 1), moved, ...rest.slice(at + 1)]
        })
        moveSort({ databaseId, viewId, sortId, ...(afterSortId === null ? {} : { afterSortId }) }, { onError })
      },
      deleteSort: (sortId) => {
        patchList("sorts", (list) => list.filter((item) => !hasId(item, sortId)))
        deleteSort({ databaseId, viewId, sortId }, { onError })
      },
      clearSorts: () => {
        patchList("sorts", () => [])
        editView({ databaseId, viewId, clear: ["sorts"] }, { onError })
      },
      clearFilters: () => {
        patchList("filters", () => [])
        editView({ databaseId, viewId, clear: ["filters"] }, { onError })
      },
      setGroup: (propertyId) => {
        if (propertyId === null) {
          patch((json) => {
            const next = { ...json }
            delete next.group
            return next
          })
          editView({ databaseId, viewId, clear: ["group"] }, { onError })
          return
        }
        const group = { propertyId, ...(view.group?.hideEmpty === undefined ? {} : { hideEmpty: view.group.hideEmpty }) }
        patch((json) => ({ ...json, group }))
        editView({ databaseId, viewId, set: { group } }, { onError })
      },
      setHideEmpty: (on) => {
        if (!view.group) return
        const group = { propertyId: view.group.propertyId, hideEmpty: on }
        patch((json) => ({ ...json, group }))
        editView({ databaseId, viewId, set: { group } }, { onError })
      },
      setOpenIn: (openIn) => {
        patch((json) => ({ ...json, openIn }))
        editView({ databaseId, viewId, set: { openIn } }, { onError })
      },
      rename: (name) => {
        const next = name.trim()
        if (next === "" || next === (view.name ?? "")) return
        patch((json) => ({ ...json, name: next }))
        editView({ databaseId, viewId, set: { name: next } }, { onError })
      },
      setLayout: (layout) => {
        if (layout === view.layout) return
        patch((json) => ({ ...json, layout }))
        editView({ databaseId, viewId, set: { layout } }, { onError })
      },
      duplicate: async () => {
        const before = new Set(orderedViews(schema).map((existing) => existing.id))
        try {
          const database = await duplicate({ databaseId, viewId })
          return orderedViews(decodeSchema(database)).find((copy) => !before.has(copy.id))?.id ?? null
        } catch {
          void invalidateDatabase(client, databaseId)
          return null
        }
      },
      remove: () => remove({ databaseId, viewId }, { onError }),
    }
  }, [editable, client, databaseId, schema, view, addFilter, editFilter, deleteFilter, addSort, editSort, moveSort, deleteSort, editView, duplicate, remove])
}

/** Adds a view after the others and answers with its id, or null when the host did not add it. */
export function useAddView(databaseId: string, schema: DatabaseSchema | undefined): ((layout: Layout, name: string) => Promise<string | null>) | null {
  const client = useQueryClient()
  const add = useAddDatabaseView().mutateAsync
  return useMemo(() => {
    if (!schema) return null
    return async (layout: Layout, name: string) => {
      const before = new Set(orderedViews(schema).map((view) => view.id))
      try {
        const database = await add({ databaseId, name, layout })
        return orderedViews(decodeSchema(database)).find((view) => !before.has(view.id))?.id ?? null
      } catch {
        void invalidateDatabase(client, databaseId)
        return null
      }
    }
  }, [client, databaseId, schema, add])
}
