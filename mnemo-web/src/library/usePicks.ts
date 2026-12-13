import { useEffect, useMemo, useRef, useState } from "react"
import type { MouseEvent } from "react"

import { isPickable, rangeKeys, resolvePicks, togglesPick } from "./picks"
import type { TreeRow } from "./tree-model"

const NONE: ReadonlySet<string> = new Set()
const EMPTY = { outermost: [], covered: NONE }

export function usePicks({
  rows,
  keys,
  openKey,
}: {
  rows: readonly TreeRow[]
  keys: readonly string[]
  openKey: string | null
}) {
  const [chosen, setChosen] = useState(NONE)
  const anchor = useRef<string | null>(null)

  // Only rows in the tree count so an action never takes something a filter or a closed folder hides.
  const picked = useMemo(
    () => (chosen.size === 0 ? NONE : new Set(keys.filter((key) => chosen.has(key)))),
    [chosen, keys],
  )
  const { outermost, covered } = useMemo(
    () => (picked.size === 0 ? EMPTY : resolvePicks(rows, keys, picked)),
    [rows, keys, picked],
  )

  const clear = () => setChosen(NONE)

  const toggle = (key: string) => {
    const index = keys.indexOf(key)
    if (index < 0 || !isPickable(rows[index])) return
    anchor.current = key
    const next = new Set(picked)
    if (!next.delete(key)) next.add(key)
    setChosen(next)
  }

  const extend = (to: string, from: string | null) => {
    if (anchor.current === null || !keys.includes(anchor.current)) anchor.current = from ?? to
    setChosen(new Set(rangeKeys(rows, keys, anchor.current, to)))
  }

  const click = (event: MouseEvent, key: string): boolean => {
    if (togglesPick(event)) {
      toggle(key)
      return true
    }
    if (event.shiftKey) {
      extend(key, openKey)
      return true
    }
    anchor.current = key
    clear()
    return false
  }

  const extendByKey = (from: string, to: string) => {
    if (picked.size === 0) anchor.current = from
    extend(to, from)
  }

  const active = picked.size > 0
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setChosen(NONE)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [active])

  return { covered, outermost, click, toggle, clear, extendByKey }
}
