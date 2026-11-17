import { useRef, type KeyboardEvent, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { cn } from "@/lib/utils"

/** The label that names a list on a module home, shared by the toolbar and the strips above it. */
export const MODULE_HOME_SECTION_LABEL = "text-[13px] font-semibold text-ink"

export interface ModuleHomeSortProps<T extends string> {
  /** The trigger text, for example "Sort: Edited". */
  label: string
  options: readonly { id: T; icon: IconName; label: string }[]
  value: T
  onChange: (id: T) => void
}

export interface ModuleHomeViewProps<T extends string> {
  /** The accessible name of the switch, for example "Layout". */
  label: string
  options: readonly { id: T; icon: IconName; label: string }[]
  value: T
  onChange: (id: T) => void
}

/** The row under a module home's header. */
export function ModuleHomeToolbar<S extends string = string, V extends string = string>({
  label,
  count,
  search,
  filter,
  sort,
  view,
}: {
  label: string
  count?: number | string
  search: { value: string; onChange: (value: string) => void; placeholder: string }
  /** A control that narrows the list, for homes that have one. */
  filter?: ReactNode
  sort: ModuleHomeSortProps<S>
  view?: ModuleHomeViewProps<V>
}) {
  return (
    <div className="flex items-center gap-2">
      <span className={MODULE_HOME_SECTION_LABEL}>{label}</span>
      {count === undefined ? null : <span className="font-mono text-[11px] text-ink-3">{count}</span>}

      <div className="ml-auto flex h-8 w-[220px] shrink-0 items-center gap-1.5 rounded-lg bg-canvas-sunken px-2.5 focus-within:shadow-[0_0_0_1px_var(--line)]">
        <AppIcon name="search" size={14} strokeWidth={1.7} className="shrink-0 text-ink-icon" />
        <input
          value={search.value}
          onChange={(event) => search.onChange(event.target.value)}
          placeholder={search.placeholder}
          aria-label={search.placeholder}
          className="min-w-0 flex-1 bg-transparent text-[13px] text-ink placeholder:text-ink-3 focus:outline-none"
        />
      </div>

      {filter}

      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" trailing={<AppIcon name="chevron-down" size={13} strokeWidth={1.7} />}>
            {sort.label}
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuRadioGroup value={sort.value} onValueChange={(id) => sort.onChange(id as S)}>
            {sort.options.map((option) => (
              <MenuRadioItem key={option.id} value={option.id} icon={option.icon}>
                {option.label}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>

      {view ? <ViewSwitch view={view} /> : null}
    </div>
  )
}

function ViewSwitch<V extends string>({ view }: { view: ModuleHomeViewProps<V> }) {
  const refs = useRef(new Map<V, HTMLButtonElement>())
  const ids = view.options.map((option) => option.id)

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown"
    const backward = event.key === "ArrowLeft" || event.key === "ArrowUp"
    if (!forward && !backward) return
    event.preventDefault()
    const next = ids[(ids.indexOf(view.value) + (forward ? 1 : -1) + ids.length) % ids.length]
    view.onChange(next)
    refs.current.get(next)?.focus()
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
