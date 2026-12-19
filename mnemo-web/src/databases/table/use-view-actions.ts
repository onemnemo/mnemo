/** The writes the filter bar, the sort popover and the settings list make, each one call to the host for the view it was drawn from. */

import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"

import {
  invalidateDatabase,
  useAddDatabaseProperty,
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
import { boardFallbackGroup, boardGroupProperty } from "../board/board-layout"
import type { Recorder } from "../history"
import { inOneEntry, intoEntry } from "../history-schema"
import type { Layout } from "../layout/layouts"
import { decodeSchema, liveProperties, orderedViews, viewById, type DatabaseSchema, type Property, type View } from "../model/schema"
import { itemsOf, newFilterOf } from "./filter-model"
import { defaultStatusOptions } from "./status-options"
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
  /** Hides or shows one board column, by its group key. */
  setColumnHidden: (groupKey: string, hidden: boolean) => void
  setOpenIn: (openIn: "peek" | "page") => void
  /** A blank name is not stored. */
  rename: (name: string) => void
  /** A switch to Board also groups by a property a board can use, when the view has none. */
  setLayout: (layout: Layout) => void
  /** Adds a Status property and groups the view by it, as one history entry. */
  addStatusGroup: () => Promise<void>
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
  const t = useT()
  const client = useQueryClient()
  const addProperty = useAddDatabaseProperty().mutateAsync
  const editViewAsync = useEditDatabaseView(databaseId).mutateAsync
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
        // Hidden columns are keys of the property's own values, so they stay only when the property does.
        const hidden = view.group?.propertyId === propertyId ? view.group.hidden : undefined
        const group = { propertyId, ...(view.group?.hideEmpty === undefined ? {} : { hideEmpty: view.group.hideEmpty }), ...(hidden ? { hidden: [...hidden] } : {}) }
        patch((json) => ({ ...json, group }))
        editView({ databaseId, viewId, set: { group } }, { onError })
      },
      setHideEmpty: (on) => {
        if (!view.group) return
        const group = { propertyId: view.group.propertyId, hideEmpty: on, ...(view.group.hidden ? { hidden: [...view.group.hidden] } : {}) }
        patch((json) => ({ ...json, group }))
        editView({ databaseId, viewId, set: { group } }, { onError })
      },
      setColumnHidden: (groupKey, hidden) => {
        if (!view.group) return
        const before = view.group.hidden ?? []
        if (before.includes(groupKey) === hidden) return
        const keys = hidden ? [...before, groupKey] : before.filter((key) => key !== groupKey)
        // The group is written whole, so the fields it already has go with the new list.
        const group = {
          propertyId: view.group.propertyId,
          ...(view.group.hideEmpty === undefined ? {} : { hideEmpty: view.group.hideEmpty }),
          ...(keys.length > 0 ? { hidden: keys } : {}),
        }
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
        const fallback = layout === "board" && !boardGroupProperty(view, schema) ? boardFallbackGroup(schema) : undefined
        const set = { layout, ...(fallback ? { group: { propertyId: fallback.id } } : {}) }
        patch((json) => ({ ...json, ...set }))
        editView({ databaseId, viewId, set }, { onError })
      },
      addStatusGroup: async () => {
        const before = new Set(liveProperties(schema).map((property) => property.id))
        try {
          await inOneEntry(databaseId, "Property", async (entry) => {
            const answer = await addProperty(intoEntry({ databaseId, name: t("NotesEditor", "DatabasePropertyTypeStatus"), type: "status", options: defaultStatusOptions(t) }, entry))
            const added = liveProperties(decodeSchema(answer)).find((property) => !before.has(property.id))
            if (!added) throw new Error("The new property is not in the answer.")
            await editViewAsync(intoEntry({ databaseId, viewId, set: { group: { propertyId: added.id } } }, entry))
          })
        } catch {
          onError()
        }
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
  }, [editable, t, client, databaseId, schema, view, addProperty, editViewAsync, addFilter, editFilter, deleteFilter, addSort, editSort, moveSort, deleteSort, editView, duplicate, remove])
}

/**
 * What a new view of the layout starts with, or null for the host's own start, which shows every property.
 * A board has only the title on its cards and shows its empty columns. A list has the title, a status and a date.
 */
function startOf(layout: Layout, schema: DatabaseSchema): Record<string, unknown> | null {
  if (layout === "table") return null
  const live = liveProperties(schema)
  const first = (type: string) => live.find((property) => property.type === type)
  const shown = layout === "board" ? [first("title")] : [first("title"), first("status") ?? first("select"), first("date")]
  const visible = shown.flatMap((property) => (property ? [property.id] : []))
  const group = layout === "board" ? boardFallbackGroup(schema) : undefined
  return { ...(visible.length > 0 ? { visible } : {}), ...(group ? { group: { propertyId: group.id, hideEmpty: false } } : {}) }
}

/** Adds a view after the others and answers with its id, or null when the host did not add it. */
export function useAddView(databaseId: string, schema: DatabaseSchema | undefined): ((layout: Layout, name: string) => Promise<string | null>) | null {
  const client = useQueryClient()
  const add = useAddDatabaseView().mutateAsync
  const editView = useEditDatabaseView(databaseId).mutateAsync
  return useMemo(() => {
    if (!schema) return null
    const addOne = async (layout: Layout, name: string, entry?: Recorder) => {
      const before = new Set(orderedViews(schema).map((view) => view.id))
      const request = { databaseId, name, layout }
      const database = await add(entry ? intoEntry(request, entry) : request)
      const id = orderedViews(decodeSchema(database)).find((view) => !before.has(view.id))?.id
      if (id === undefined) throw new Error("The new view is not in the answer.")
      return id
    }
    return async (layout: Layout, name: string) => {
      try {
        const set = startOf(layout, schema)
        if (!set) return await addOne(layout, name)
        return await inOneEntry(databaseId, "View", async (entry) => {
          const id = await addOne(layout, name, entry)
          await editView(intoEntry({ databaseId, viewId: id, set }, entry))
          return id
        })
      } catch {
        void invalidateDatabase(client, databaseId)
        return null
      }
    }
  }, [client, databaseId, schema, add, editView])
}
