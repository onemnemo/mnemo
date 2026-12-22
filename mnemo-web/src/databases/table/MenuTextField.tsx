/** A text field in a menu. It is focused when the menu opens and saved however the menu closes. */

import { useEffect, useRef } from "react"

import { isComposingKey } from "@/lib/composing"

export function MenuTextField({
  initial,
  label,
  placeholder,
  maxLength = 200,
  onCommit,
  onEnter,
}: {
  initial: string
  label: string
  placeholder?: string
  maxLength?: number
  onCommit: (text: string) => void
  onEnter?: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const value = useRef(initial)
  const sent = useRef(initial)
  const commit = () => {
    // The host only accepts one line without control characters. A pasted tab is a control character.
    const text = value.current.replace(/\p{Cc}+/gu, " ").trim()
    if (text === sent.current) return
    sent.current = text
    onCommit(text)
  }
  // Wait because the menu focuses itself after this field mounts.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      input.current?.focus()
      input.current?.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  // Save on unmount. A click outside removes the field and blur may not fire.
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => () => commitRef.current(), [])
  return (
    <label className="mx-0.5 mb-1 flex h-8 items-center rounded-md border border-line px-2 focus-within:border-accent">
      <input
        ref={input}
        defaultValue={initial}
        maxLength={maxLength}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => {
          value.current = event.target.value
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          // Otherwise the menu treats typing as item search and moves focus.
          event.stopPropagation()
          if (isComposingKey(event)) return
          if (event.key === "Enter") {
            event.preventDefault()
            commit()
            onEnter?.()
          } else if (event.key === "ArrowDown") {
            event.preventDefault()
            event.currentTarget.closest<HTMLElement>("[role='menu']")?.querySelector<HTMLElement>("[role^='menuitem']")?.focus()
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}
