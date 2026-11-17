import type { KeyboardEvent, ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { middleClickOpens, NewTabMenu } from "@/components/shell/sidebar/OpenInNewTab"
import { Keycap } from "@/components/ui/keycap"
import { cn } from "@/lib/utils"

const FOCUS_INSET =
  "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"

/** The find box at the top: it looks like a field and behaves like a button that opens the palette. */
export function SidebarSearch({
  onOpen,
  label,
  chord,
}: {
  onOpen: () => void
  label: string
  chord: string | null
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex h-[30px] w-full items-center gap-2 rounded-[7px] pl-[9px] pr-1.5 text-[13.5px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]",
        "transition-[background-color,transform] hover:bg-frame-hover active:scale-[0.985] motion-reduce:active:scale-100",
        FOCUS_INSET,
      )}
      style={{ transitionDuration: "var(--duration-fast)" }}
    >
      <AppIcon name="search" size={15} />
      <span className="flex-1 text-left">{label}</span>
      {chord ? <Keycap chord={chord} muted /> : null}
    </button>
  )
}

export interface SidebarMode<T extends string> {
  value: T
  label: string
  icon: string
  /** The page the mode opens, for the gestures that open it in a tab of its own. */
  route?: string
}

/**
 * Which list the sidebar shows. The chosen mode grows to show its label and the others collapse to
 * their icon, so four modes fit in 232px without truncation. A radio group: one tab stop, moved with
 * the arrows, Home and End, and choosing a mode is moving to it.
 */
export function SidebarModes<T extends string>({
  value,
  modes,
  label,
  onChange,
}: {
  value: T
  modes: readonly SidebarMode<T>[]
  label: string
  onChange: (next: T) => void
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = modes.findIndex((mode) => mode.value === value)
    let at: number
    if (event.key === "ArrowRight" || event.key === "ArrowDown") at = (current + 1) % modes.length
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") at = (current - 1 + modes.length) % modes.length
    else if (event.key === "Home") at = 0
    else if (event.key === "End") at = modes.length - 1
    else return
    event.preventDefault()
    if (at !== current) onChange(modes[at].value)
    ;(event.currentTarget.parentElement?.children[at] as HTMLElement | undefined)?.focus()
  }

  return (
    <div role="radiogroup" aria-label={label} className="mb-0.5 mt-2.5 flex gap-0.5">
      {modes.map((mode) => {
        const on = mode.value === value
        const button = (
          <button
            key={mode.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={mode.label}
            title={on ? undefined : mode.label}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(mode.value)}
            onKeyDown={onKeyDown}
            {...(mode.route ? middleClickOpens(mode.route) : {})}
            className={cn(
              "flex h-[30px] min-w-8 items-center justify-center gap-[7px] rounded-[7px] text-[14px] font-semibold",
              "transition-[background-color,color,padding,transform] active:scale-[0.985] motion-reduce:active:scale-100",
              on ? "bg-frame-active pl-[9px] pr-[11px] text-ink" : "px-2 text-ink-3 hover:bg-frame-hover hover:text-ink",
              FOCUS_INSET,
            )}
            style={{ transitionDuration: "var(--duration-fast)" }}
          >
            <AppIcon name={mode.icon} size={16} />
            {on ? <span>{mode.label}</span> : null}
          </button>
        )
        return mode.route ? (
          <NewTabMenu key={mode.value} route={mode.route}>
            {button}
          </NewTabMenu>
        ) : (
          button
        )
      })}
    </div>
  )
}

export function SidebarSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="mt-[18px] first:mt-0">
      <div className="mb-1 flex h-5 items-center px-2 text-[12px] font-medium text-ink-3">{label}</div>
      {children}
    </div>
  )
}

/** One 30px row of the sidebar that is not part of the tree: Study, Trash, Import. */
export function SidebarRow({
  label,
  icon,
  count,
  current,
  route,
  onSelect,
}: {
  label: string
  icon: string
  count?: number | string
  current?: boolean
  /** The page the row opens, when it can open in a tab of its own. */
  route?: string
  onSelect: () => void
}) {
  const row = (
    <button
      type="button"
      onClick={onSelect}
      {...(route ? middleClickOpens(route) : {})}
      aria-current={current ? "page" : undefined}
      className={cn(
        "flex h-[30px] w-full items-center gap-[9px] rounded-md pl-2 pr-1.5 text-left text-[14px] font-medium transition-colors",
        current ? "bg-frame-active text-ink" : "text-ink-2 hover:bg-frame-hover",
        FOCUS_INSET,
      )}
      style={{ transitionDuration: "var(--duration-instant)" }}
    >
      <span className="grid size-4 shrink-0 place-items-center text-ink-3">
        <AppIcon name={icon} size={16} />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count != null ? (
        <em className="shrink-0 pr-1 text-[12.5px] font-normal not-italic tabular-nums text-ink-3">{count}</em>
      ) : null}
    </button>
  )
  return route ? <NewTabMenu route={route}>{row}</NewTabMenu> : row
}
