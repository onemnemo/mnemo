// Unmount fires no finish call. Teardown commits the last tracked value.

import { useCallback, useEffect, useRef } from "react"

import { onShutdown } from "@/app/shutdown"

export interface FieldFlush<T> {
  // Only the first call counts so the blur after a cancel cannot commit.
  finish(value: T | null): void | Promise<unknown>
  track(value: T): void
}

export function useFieldFlush<T>(
  initial: T,
  commit: (value: T | null) => void | Promise<unknown>,
): FieldFlush<T> {
  const done = useRef(false)
  // A blur does not fire for a removed element. The typed value is tracked.
  const latest = useRef(initial)
  // Read at commit time so the effect runs once and still calls the latest commit.
  const write = useRef(commit)
  write.current = commit
  const writing = useRef<void | Promise<unknown>>(undefined)

  const finish = useCallback((value: T | null): void | Promise<unknown> => {
    if (done.current) {
      return
    }
    done.current = true
    writing.current = write.current(value)
    return writing.current
  }, [])

  const queued = useRef<{ cancelled: boolean } | null>(null)

  useEffect(() => {
    // The flush waits a microtask. Strict Mode setup can cancel it.
    if (queued.current) {
      queued.current.cancelled = true
      queued.current = null
    }

    // Native window close does not unmount React. Await the write before the shutdown handshake completes. This
    // applies to a write a blur has already started too.
    const unregister = onShutdown(async () => {
      void finish(latest.current)
      await writing.current
    })

    return () => {
      unregister()
      const flush = { cancelled: false }
      queued.current = flush
      queueMicrotask(() => {
        if (flush.cancelled) {
          return
        }
        queued.current = null
        void finish(latest.current)
      })
    }
  }, [finish])

  return {
    finish,
    track: useCallback((value: T) => {
      latest.current = value
    }, []),
  }
}
