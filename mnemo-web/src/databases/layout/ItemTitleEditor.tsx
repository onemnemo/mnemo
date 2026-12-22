/** The title field of a card or a list row being renamed. Return and Escape keep what was typed, as in the table. */

import { useRef } from "react"

import { isComposingKey } from "@/lib/composing"

import { TitleEditor } from "../table/TitleEditor"

export function ItemTitleEditor({ initial, onFinish }: { initial: string; onFinish: (title: string, refocus: boolean) => void }) {
  const draft = useRef(initial)
  const ended = useRef(false)
  const end = (refocus: boolean) => {
    if (ended.current) return
    ended.current = true
    onFinish(draft.current, refocus)
  }
  return (
    <span
      className="flex min-w-0 flex-1"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if ((event.key !== "Enter" && event.key !== "Escape") || isComposingKey(event)) return
        event.preventDefault()
        event.stopPropagation()
        end(true)
      }}
    >
      <TitleEditor
        initial={initial}
        seeded={false}
        onChange={(value) => {
          draft.current = value
        }}
        onBlur={() => end(false)}
      />
    </span>
  )
}
