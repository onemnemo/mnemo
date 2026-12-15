import { useCallback, useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { onAppEvent } from "@/events/subscribers"
import { EventType, type AppEvent } from "@/events/types"
import { useT } from "@/i18n/useT"
import { appliedIds, onSyncApplied, SyncKind } from "@/sync/applied"

import {
  applyMindmapOps,
  arrangeMindmap,
  countArrange,
  foldEditIntoCache,
  foldNoticeIntoCache,
  foldRestoreIntoCache,
  mapKey,
  restoreMindmap,
  type ArrangeCount,
  type EditOutcome,
  type MindmapEditError,
  type MindmapOpsResult,
} from "../api"
import type { MindmapDocument } from "../model/document"
import {
  canRedo,
  canUndo,
  emptyHistory,
  record,
  redo as popRedo,
  redoLabel,
  retract,
  settle,
  topCreated,
  undo as popUndo,
  undoLabel,
  type HistoryState,
} from "../model/history"
import {
  adoptRevision,
  beginWrite,
  classify,
  endWrite,
  initialLiveRevision,
  type LiveRevisionState,
  type MindmapChangedNotice,
} from "../model/live-revision"
import type { MindmapOp } from "../model/ops"

export interface EditStep {
  label: string
  coalesceKey?: string | null
  retracts?: string
}

export interface MindmapEditor {
  apply(ops: MindmapOp[], step: EditStep): Promise<MindmapOpsResult | null>
  arrange(
    sizes: Record<string, [number, number]>,
    step: EditStep,
    algorithm?: string,
  ): Promise<MindmapOpsResult | null>
  countArrange(sizes: Record<string, [number, number]>, signal?: AbortSignal): Promise<ArrangeCount | null>
  drain(): Promise<void>
  undo(): void
  redo(): void
  canUndo: boolean
  canRedo: boolean
  undoLabel: string | undefined
  redoLabel: string | undefined
  rejected: MindmapEditError | null
  reloaded: boolean
  closed: boolean
}

export function useMindmapEditor(mapId: string | null, revision?: number): MindmapEditor {
  const client = useQueryClient()
  const t = useT()
  const [history, setHistoryState] = useState<HistoryState>(emptyHistory)
  const [rejected, setRejected] = useState<MindmapEditError | null>(null)
  const [reloaded, setReloaded] = useState(false)
  const [closed, setClosed] = useState(false)

  const historyRef = useRef(history)
  const liveRef = useRef<LiveRevisionState>(initialLiveRevision(0))
  // A write in the air during a map switch must not be filed under the new map.
  const openRef = useRef(mapId)
  // Writes chain onto the previous one. No batch is built against a revision still in flight.
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  const reloadEpochRef = useRef(0)

  const setHistory = useCallback((next: HistoryState) => {
    historyRef.current = next
    setHistoryState(next)
  }, [])

  useEffect(() => {
    openRef.current = mapId
    historyRef.current = emptyHistory()
    setHistoryState(historyRef.current)
    liveRef.current = initialLiveRevision(0)
    setRejected(null)
    setReloaded(false)
    setClosed(false)
  }, [mapId])

  useEffect(() => {
    if (revision === undefined) {
      return
    }
    liveRef.current = adoptRevision(liveRef.current, revision)
    const stack = historyRef.current
    if (stack.past.length === 0 && stack.future.length === 0 && stack.revision !== revision) {
      setHistory(emptyHistory(revision))
    }
  }, [revision, setHistory])

  const revisionOf = useCallback(
    (id: string): number => client.getQueryData<MindmapDocument>(mapKey(id))?.revision ?? 0,
    [client],
  )

  const reload = useCallback(
    (id: string) => {
      reloadEpochRef.current += 1
      setHistory(emptyHistory())
      setReloaded(true)
      void client.invalidateQueries({ queryKey: mapKey(id) })
    },
    [client, setHistory],
  )

  const enqueue = useCallback(<T,>(work: () => Promise<T>): Promise<T> => {
    const next = queueRef.current.then(work, work)
    queueRef.current = next.catch(() => undefined)
    return next
  }, [])

  const drain = useCallback(async (): Promise<void> => {
    let tail: Promise<unknown>
    do {
      tail = queueRef.current
      await tail
    } while (queueRef.current !== tail)
  }, [])

  const commit = useCallback(
    (
      step: EditStep,
      send: (id: string, revision: number) => Promise<EditOutcome>,
    ): Promise<MindmapOpsResult | null> =>
      enqueue(async () => {
        if (!mapId) {
          return null
        }

        const before = revisionOf(mapId)
        const epoch = reloadEpochRef.current
        // Counted only while this map is open. Otherwise a write in flight would never clear.
        const counted = openRef.current === mapId
        if (counted) {
          liveRef.current = beginWrite(liveRef.current)
        }
        try {
          const outcome = await send(mapId, before)

          const open = counted && openRef.current === mapId
          // A notice can arrive before the answer. The stack may already be dropped by then.
          const overtaken = open && reloadEpochRef.current !== epoch

          if (outcome.status !== "applied") {
            if (open) {
              liveRef.current = endWrite(liveRef.current, outcome.error.revision)
              setRejected(outcome.error)
              reload(mapId)
            }
            return null
          }

          const { result } = outcome
          if (open) {
            liveRef.current = endWrite(liveRef.current, result.revision)
            setRejected(null)
            if (!overtaken) {
              setReloaded(false)
            }
          }

          if (overtaken) {
            return result
          }

          if (result.revision === before) {
            return result
          }

          if (!foldEditIntoCache(client, mapId, result)) {
            if (open) {
              reload(mapId)
            }
            return result
          }

          if (open && result.undo && result.redo) {
            const stack = historyRef.current
            setHistory(
              step.retracts !== undefined && topCreated(stack, step.retracts)
                ? retract(stack, result.revision)
                : record(
                    stack,
                    {
                      undo: result.undo,
                      redo: result.redo,
                      label: step.label,
                      coalesceKey: step.coalesceKey ?? null,
                    },
                    result.revision,
                  ),
            )
          }
          return result
        } catch (error) {
          if (counted && openRef.current === mapId) {
            liveRef.current = endWrite(liveRef.current, revisionOf(mapId))
          }
          throw error
        }
      }),
    [client, enqueue, mapId, reload, revisionOf, setHistory],
  )

  const apply = useCallback(
    (ops: MindmapOp[], step: EditStep): Promise<MindmapOpsResult | null> =>
      ops.length === 0
        ? Promise.resolve(null)
        : commit(step, (id, revision) => applyMindmapOps(id, revision, ops)),
    [commit],
  )

  const arrange = useCallback(
    (
      sizes: Record<string, [number, number]>,
      step: EditStep,
      algorithm?: string,
    ): Promise<MindmapOpsResult | null> =>
      commit(step, (id, revision) => arrangeMindmap(id, revision, sizes, algorithm)),
    [commit],
  )

  const count = useCallback(
    (sizes: Record<string, [number, number]>, signal?: AbortSignal): Promise<ArrangeCount | null> =>
      mapId ? countArrange(mapId, revisionOf(mapId), sizes, signal) : Promise.resolve(null),
    [mapId, revisionOf],
  )

  const travel = useCallback(
    (direction: "undo" | "redo") =>
      void enqueue(async () => {
        if (!mapId || openRef.current !== mapId) {
          return
        }
        const stack = historyRef.current
        const step = direction === "undo" ? popUndo(stack) : popRedo(stack)
        if (!step) {
          return
        }

        const delta = direction === "undo" ? step.entry.undo : step.entry.redo
        const epoch = reloadEpochRef.current
        liveRef.current = beginWrite(liveRef.current)
        let outcome
        try {
          outcome = await restoreMindmap(mapId, stack.revision, delta)
        } catch (error) {
          if (openRef.current === mapId) {
            liveRef.current = endWrite(liveRef.current, revisionOf(mapId))
          }
          throw error
        }

        const open = openRef.current === mapId

        if (outcome.status !== "applied") {
          if (open) {
            liveRef.current = endWrite(liveRef.current, outcome.error.revision)
            setRejected(outcome.error)
            reload(mapId)
          }
          return
        }

        if (open) {
          liveRef.current = endWrite(liveRef.current, outcome.result.revision)
          if (reloadEpochRef.current !== epoch) {
            return
          }
        }
        if (!foldRestoreIntoCache(client, mapId, delta, outcome.result)) {
          if (open) {
            reload(mapId)
          }
          return
        }
        if (!open) {
          return
        }
        setRejected(null)
        setReloaded(false)
        setHistory(settle(step.next, outcome.result.revision))
      }),
    [client, enqueue, mapId, reload, revisionOf, setHistory],
  )

  useEffect(() => {
    if (!mapId) {
      return
    }
    return onAppEvent(EventType.MindmapChanged, (event: AppEvent) => {
      const notice = event.data as MindmapChangedNotice
      const action = classify(liveRef.current, notice, mapId)
      if (action === "ignore") {
        return
      }
      if (action === "closed") {
        setClosed(true)
        return
      }
      if (
        action === "fold" &&
        notice.undo &&
        notice.redo &&
        notice.order &&
        notice.baseRevision !== undefined &&
        foldNoticeIntoCache(client, mapId, notice.redo, notice.baseRevision, notice.revision, notice.order)
      ) {
        liveRef.current = adoptRevision(liveRef.current, notice.revision)
        setHistory(
          record(
            historyRef.current,
            {
              undo: notice.undo,
              redo: notice.redo,
              label: t("Mindmap", notice.kind === "renamed" ? "Rename" : "ExternalChange"),
              coalesceKey: null,
            },
            notice.revision,
          ),
        )
        return
      }
      liveRef.current = adoptRevision(liveRef.current, notice.revision)
      reload(mapId)
    })
  }, [client, mapId, reload, setHistory, t])

  // Sync writes through the store and not the map service. It raises no change notice of its own.
  useEffect(() => {
    if (!mapId) {
      return
    }
    return onSyncApplied((event) => {
      const ids = appliedIds(event, SyncKind.Mindmap)
      if (ids === "all" || ids?.includes(mapId)) {
        reload(mapId)
      }
    })
  }, [mapId, reload])

  return {
    apply,
    arrange,
    countArrange: count,
    drain,
    undo: useCallback(() => travel("undo"), [travel]),
    redo: useCallback(() => travel("redo"), [travel]),
    canUndo: canUndo(history),
    canRedo: canRedo(history),
    undoLabel: undoLabel(history),
    redoLabel: redoLabel(history),
    rejected,
    reloaded,
    closed,
  }
}
