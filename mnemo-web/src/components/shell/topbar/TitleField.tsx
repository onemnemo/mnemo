import { useLayoutEffect, useRef, useState } from "react"

import type { TitleEdit } from "@/nav/trail-title"

export function TitleField({ initial, edit }: { initial: string; edit: TitleEdit }) {
  const [draft, setDraft] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const settled = useRef(false)

  useLayoutEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])

  const finish = (commit: boolean, refocus: boolean) => {
    if (settled.current) return
    settled.current = true
    if (commit) edit.onCommit(draft, refocus)
    else edit.onCancel(refocus)
  }

  return (
    <input
      ref={input}
      value={draft}
      aria-label={edit.label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true, false)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === "Enter") {
          event.preventDefault()
          finish(true, true)
        } else if (event.key === "Escape") {
          event.preventDefault()
          finish(false, true)
        }
      }}
      style={{ width: `${Math.max(6, draft.length + 1)}ch` }}
      className="h-7 min-w-0 max-w-full rounded-md bg-canvas px-1.5 text-[14px] font-medium tracking-[-0.008em] text-ink outline-none shadow-[inset_0_0_0_1px_var(--line),0_0_0_2px_var(--accent)]"
    />
  )
}
