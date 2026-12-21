/** The name field at the top of a menu. It takes the caret as the menu opens and writes what is in it when the menu closes, however it closes. */

import { useEffect, useRef } from "react"

export function MenuNameField({
  initial,
  label,
  placeholder,
  onCommit,
  onEnter,
}: {
  initial: string
  label: string
  placeholder?: string
  onCommit: (name: string) => void
  onEnter: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const value = useRef(initial)
  const sent = useRef(initial)
  const commit = () => {
    const name = value.current.trim()
    if (name === sent.current) return
    sent.current = name
    onCommit(name)
  }
  // The menu puts focus on itself as it opens, after this field mounts.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      input.current?.focus()
      input.current?.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  // A press outside closes the menu and removes the field, and blur is not sure to fire on removal.
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => () => commitRef.current(), [])
  return (
    <label className="mx-0.5 mb-1 flex h-8 items-center rounded-md border border-line px-2 focus-within:border-accent">
      <input
        ref={input}
        defaultValue={initial}
        maxLength={200}
        aria-label={label}
        placeholder={placeholder}
        onChange={(event) => {
          value.current = event.target.value
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          // The menu would read typed letters as a search for an item and move focus onto it.
          event.stopPropagation()
          if (event.nativeEvent.isComposing) return
          if (event.key === "Enter") {
            event.preventDefault()
            commit()
            onEnter()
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
