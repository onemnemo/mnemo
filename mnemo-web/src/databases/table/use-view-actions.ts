import { useQueryClient } from "@tanstack/react-query"
import { useMemo } from "react"

import { useT } from "@/i18n/useT"

import {
  invalidateDatabase,
  useAddDatabaseProperty,
  useAddDatabaseView,
  useAddViewFilter,
  useAddViewSort,
  useDeleteViewFilter,
  useDeleteViewSort,
  useEditDatabaseView,
  useEditViewFilter,
  useEditViewSort,
  useMoveViewSort,
} from "../api"
import type { Recorder } from "../history"
import { inOneEntry, intoEntry } from "../history-schema"
import { type Layout, LAYOUTS } from "../layout/layouts"
import { decodeSchema, isRecord, itemsOf, liveProperties, orderedViews, viewById, type DatabaseSchema, type Property, type View, type ViewGroup } from "../model/schema"
import { groupPropertyOf } from "../view/engine"
import { newFilterOf } from "./filter-model"
import { defaultStatusOptions } from "./status-options"
import { patchCachedView, type ViewFields, writeViewFields } from "./view-cache"

export interface FilterChange {
  condition?: string
  /** If missing the stored value is kept. Use `clearValue` to remove it. */
  value?: NonNullable<unknown>
  clearValue?: boolean
}

export interface ViewActions {
  /** Null if the host did not create the filter. */
  addFilter: (property: Property) => Promise<string | null>
  editFilter: (filterId: string, change: FilterChange) => void
  deleteFilter: (filterId: string) => void
  /** True if the host accepted the sort. */
  addSort: (propertyId: string) => Promise<boolean>
  editSort: (sortId: string, set: { propertyId?: string; direction?: "asc" | "desc" }) => void
  /** Moves the sort after `afterSortId`, or first if null. */
  moveSort: (sortId: string, afterSortId: string | null) => void
  deleteSort: (sortId: string) => void
  clearSorts: () => void
  clearFilters: () => void
  setGroup: (propertyId: string | null) => void
  setHideEmpty: (on: boolean) => void
  setColumnHidden: (groupKey: string, hidden: boolean) => void
  setOpenIn: (openIn: "peek" | "page") => void
  /** Also clears the view name if it is just a layout name. */
  setLayout: (layout: Layout) => void
  /** Adds a Status property. A board with nothing to group by then uses it. */
  addStatusGroup: () => Promise<void>
}

const hasId = (value: unknown, id: string) => isRecord(value) && value.id === id

/** Null in a read-only view. */
export function useViewActions(
  databaseId: string,
  schema: DatabaseSchema | undefined,
  view: View | undefined,
  editable: boolean,
): ViewActions | null {
  const t = useT()
  const client = useQueryClient()
  const addProperty = useAddDatabaseProperty().mutateAsync
  const addFilter = useAddViewFilter(databaseId).mutateAsync
  const editFilter = useEditViewFilter(databaseId).mutate
  const deleteFilter = useDeleteViewFilter(databaseId).mutate
  const addSort = useAddViewSort(databaseId).mutateAsync
  const editSort = useEditViewSort(databaseId).mutate
  const moveSort = useMoveViewSort(databaseId).mutate
  const deleteSort = useDeleteViewSort(databaseId).mutate
  const editView = useEditDatabaseView(databaseId).mutate

  return useMemo<ViewActions | null>(() => {
    if (!editable || !schema || !view) return null
    const viewId = view.id
    const write = (set: ViewFields) => writeViewFields(client, editView, databaseId, viewId, set)
    const patch = (apply: (json: Record<string, unknown>) => Record<string, unknown>) => patchCachedView(client, databaseId, viewId, apply)
    const patchList = (key: "filters" | "sorts", apply: (list: unknown[]) => unknown[]) =>
      patch((json) => {
        const current: unknown = json[key]
        return { ...json, [key]: apply(Array.isArray(current) ? current : []) }
      })
    // The host replaces the whole group so every setting is sent. Hidden keys are values of one property and only fit that one.
    const groupFor = (propertyId: string, change: Partial<Pick<ViewGroup, "hideEmpty" | "hidden">> = {}) => {
      const hiddenBefore = view.group?.propertyId === propertyId ? view.group.hidden : undefined
      const { hideEmpty, hidden } = { hideEmpty: view.group?.hideEmpty, hidden: hiddenBefore, ...change }
      return { propertyId, ...(hideEmpty === undefined ? {} : { hideEmpty }), ...(hidden ? { hidden: [...hidden] } : {}) }
    }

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
        editFilter({
          databaseId,
          viewId,
          filterId,
          ...(change.condition !== undefined || change.value !== undefined
            ? { set: { ...(change.condition !== undefined ? { condition: change.condition } : {}), ...(change.value !== undefined ? { value: change.value } : {}) } }
            : {}),
          ...(change.clearValue ? { clear: ["value" as const] } : {}),
        })
      },
      deleteFilter: (filterId) => {
        patchList("filters", (list) => list.filter((item) => !hasId(item, filterId)))
        deleteFilter({ databaseId, viewId, filterId })
      },
      addSort: (propertyId) =>
        addSort({ databaseId, viewId, propertyId, direction: "asc" }).then(
          () => true,
          () => false,
        ),
      editSort: (sortId, set) => {
        patchList("sorts", (list) => list.map((item) => (hasId(item, sortId) && isRecord(item) ? { ...item, ...set } : item)))
        editSort({ databaseId, viewId, sortId, set })
      },
      moveSort: (sortId, afterSortId) => {
        patchList("sorts", (list) => {
          const moved = list.find((item) => hasId(item, sortId))
          if (moved === undefined) return list
          const rest = list.filter((item) => item !== moved)
          const at = afterSortId === null ? -1 : rest.findIndex((item) => hasId(item, afterSortId))
          return [...rest.slice(0, at + 1), moved, ...rest.slice(at + 1)]
        })
        moveSort({ databaseId, viewId, sortId, ...(afterSortId === null ? {} : { afterSortId }) })
      },
      deleteSort: (sortId) => {
        patchList("sorts", (list) => list.filter((item) => !hasId(item, sortId)))
        deleteSort({ databaseId, viewId, sortId })
      },
      clearSorts: () => {
        patchList("sorts", () => [])
        editView({ databaseId, viewId, clear: ["sorts"] })
      },
      clearFilters: () => {
        patchList("filters", () => [])
        editView({ databaseId, viewId, clear: ["filters"] })
      },
      setGroup: (propertyId) => {
        if (propertyId === null) {
          patch((json) => {
            const next = { ...json }
            delete next.group
            return next
          })
          editView({ databaseId, viewId, clear: ["group"] })
          return
        }
        write({ group: groupFor(propertyId) })
      },
      setHideEmpty: (on) => {
        const property = groupPropertyOf(view, schema)
        if (!property) return
        write({ group: groupFor(property.id, { hideEmpty: on }) })
      },
      setColumnHidden: (groupKey, hidden) => {
        const property = groupPropertyOf(view, schema)
        if (!property) return
        const stored = view.group?.propertyId === property.id ? view.group : undefined
        const before = stored?.hidden ?? []
        if (before.includes(groupKey) === hidden) return
        const keys = hidden ? [...before, groupKey] : before.filter((key) => key !== groupKey)
        write({ group: groupFor(property.id, { hideEmpty: stored?.hideEmpty, hidden: keys.length > 0 ? keys : undefined }) })
      },
      setOpenIn: (openIn) => {
        write({ openIn })
      },
      setLayout: (layout) => {
        if (layout === view.layout) return
        // Old views were named after their layout. Clear that name or the tab is wrong after the switch.
        const namedAfterLayout = LAYOUTS.some((info) => t("NotesEditor", info.viewKey) === view.name)
        write({ layout, ...(namedAfterLayout ? { name: "" } : {}) })
      },
      addStatusGroup: async () => {
        await addProperty({ databaseId, name: t("NotesEditor", "DatabasePropertyTypeStatus"), type: "status", options: defaultStatusOptions(t) }).catch(() => undefined)
      },
    }
  }, [editable, t, client, databaseId, schema, view, addProperty, addFilter, editFilter, deleteFilter, addSort, editSort, moveSort, deleteSort, editView])
}

/**
 * Initial settings for a new view. Null uses the host default with every property.
 * A board shows only the title. A list shows the title, a status or select and a date.
 */
function startOf(layout: Layout, schema: DatabaseSchema): Record<string, unknown> | null {
  if (layout === "table") return null
  const live = liveProperties(schema)
  const first = (type: string) => live.find((property) => property.type === type)
  const shown = layout === "board" ? [first("title")] : [first("title"), first("status") ?? first("select"), first("date")]
  const visible = shown.flatMap((property) => (property ? [property.id] : []))
  return { ...(visible.length > 0 ? { visible } : {}) }
}

/** Adds a view at the end with the row order of `orderFromViewId`. Returns its id, or null on failure. */
export function useAddView(
  databaseId: string,
  schema: DatabaseSchema | undefined,
  orderFromViewId: string | undefined,
): ((layout: Layout) => Promise<string | null>) | null {
  const client = useQueryClient()
  const add = useAddDatabaseView().mutateAsync
  const editView = useEditDatabaseView(databaseId).mutateAsync
  return useMemo(() => {
    if (!schema) return null
    const addOne = async (layout: Layout, entry?: Recorder) => {
      const before = new Set(orderedViews(schema).map((view) => view.id))
      const request = { databaseId, name: "", layout, ...(orderFromViewId === undefined ? {} : { orderFromViewId }) }
      const database = await add(entry ? intoEntry(request, entry) : request)
      const id = orderedViews(decodeSchema(database)).find((view) => !before.has(view.id))?.id
      if (id === undefined) throw new Error("The new view is not in the answer.")
      return id
    }
    return async (layout: Layout) => {
      try {
        const set = startOf(layout, schema)
        if (!set) return await addOne(layout)
        return await inOneEntry(databaseId, "View", async (entry) => {
          const id = await addOne(layout, entry)
          await editView(intoEntry({ databaseId, viewId: id, set }, entry))
          return id
        })
      } catch {
        void invalidateDatabase(client, databaseId)
        return null
      }
    }
  }, [client, databaseId, schema, orderFromViewId, add, editView])
}
