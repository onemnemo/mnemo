import { useRef, type KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"

import type { ModuleHomeChoice } from "./ModuleHomeToolbar"

export function ModuleHomeViewSwitch<V extends string>({ view }: { view: ModuleHomeChoice<V> }) {
  const refs = useRef(new Map<V, HTMLButtonElement>())
  const ids = view.options.map((option) => option.id)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = rovingIndex(event.key, ids.indexOf(view.value), ids.length)
    if (at === null) return
    event.preventDefault()
    view.onChange(ids[at])
    refs.current.get(ids[at])?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={view.label}
      onKeyDown={onKeyDown}
      className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg bg-canvas-sunken p-0.5"
    >
      {view.options.map((option) => {
        const checked = view.value === option.id
        return (
          <button
            key={option.id}
            ref={(node) => {
              if (node) refs.current.set(option.id, node)
              else refs.current.delete(option.id)
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.label}
            title={option.label}
            tabIndex={checked ? 0 : -1}
            onClick={() => view.onChange(option.id)}
            className={cn(
              "grid size-7 place-items-center rounded-md transition-colors",
              checked ? "bg-canvas text-ink shadow-[0_1px_2px_oklch(0_0_0/0.07)]" : "text-ink-3 hover:text-ink-2",
            )}
          >
            <AppIcon name={option.icon} size={16} strokeWidth={1.7} />
          </button>
        )
      })}
    </div>
  )
}
