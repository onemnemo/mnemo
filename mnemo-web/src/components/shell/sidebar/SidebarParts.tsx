import type { KeyboardEvent, ReactNode } from "react"

import { middleClickOpens } from "@/app/tabs/middle-click"
import { AppIcon } from "@/components/icon/AppIcon"
import { NewTabMenu } from "@/components/shell/sidebar/NewTabMenu"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { formatChordParts } from "@/keybinds/chord"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"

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
        "group/search mt-1 flex h-8 w-full shrink-0 items-center gap-[9px] rounded-md px-2 text-[14px] text-ink-2",
        "transition-colors hover:bg-frame-hover hover:text-ink",
        FOCUS_INSET,
      )}
      style={{ transitionDuration: "var(--duration-fast)" }}
    >
      <AppIcon name="search" size={16} className="text-ink-3" />
      <span className="flex-1 text-left">{label}</span>
      {chord && (
        <span className="flex gap-1 text-[11.5px] text-ink-3 opacity-0 transition-opacity duration-[var(--duration-fast)] group-hover/search:opacity-100 group-focus-visible/search:opacity-100">
          {formatChordParts(chord).map((key, index) => <kbd key={index} className="font-sans">{key}</kbd>)}
        </span>
      )}
    </button>
  )
}

export interface SidebarMode<T extends string> {
  value: T
  label: string
  icon: string
  route?: string
}

interface ModeProps<T extends string> {
  value: T
  modes: readonly SidebarMode<T>[]
  label: string
  onChange: (next: T) => void
}

export function SidebarDropdown<T extends string>({ value, modes, label, onChange }: ModeProps<T>) {
  const current = modes.find((mode) => mode.value === value)
  if (!current) return null
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`${label}, ${current.label}`}
          className={cn(
            "flex h-8 w-full min-w-0 items-center gap-[9px] rounded-md pl-2 pr-9 text-[14px] font-medium text-ink",
            "transition-colors hover:bg-frame-hover data-[state=open]:bg-frame-active",
            FOCUS_INSET,
          )}
        >
          <AppIcon name={current.icon} size={16} className="text-ink-icon" />
          <span className="truncate">{current.label}</span>
          <AppIcon name="chevron-down" size={13} className="-ml-1 text-ink-3" />
        </button>
      </MenuTrigger>
      <MenuContent className="w-[calc(var(--sidebar-w)-20px)]">
        <MenuRadioGroup value={value} onValueChange={(key) => {
          const next = modes.find((mode) => mode.value === key)
          if (next) onChange(next.value)
        }}>
          {modes.map((mode) => (
            <MenuRadioItem key={mode.value} value={mode.value} icon={mode.icon}>{mode.label}</MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  )
}

export function SidebarModes<T extends string>({
  value, modes, label, onChange, compact = false,
}: ModeProps<T> & { compact?: boolean }) {
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = modes.findIndex((mode) => mode.value === value)
    const at = rovingIndex(event.key, current, modes.length)
    if (at === null) return
    event.preventDefault()
    if (at !== current) onChange(modes[at].value)
    const target = event.currentTarget.parentElement?.children[at]
    if (target instanceof HTMLElement) target.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-orientation={compact ? "horizontal" : "vertical"}
      className={compact ? "flex min-w-0 items-center gap-px pr-8" : "mb-2 flex flex-col gap-px"}
    >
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
              "flex h-8 items-center rounded-md text-[14px] transition-colors",
              compact ? "min-w-7 justify-center gap-1.5 px-1.5" : "w-full gap-[9px] px-2",
              compact && on && "px-2",
              on ? "bg-frame-active font-medium text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
              FOCUS_INSET,
            )}
            style={{ transitionDuration: "var(--duration-fast)" }}
          >
            <AppIcon name={mode.icon} size={16} className={on ? "text-ink" : "text-ink-icon"} />
            {(!compact || on) && <span className="truncate">{mode.label}</span>}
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
    <div role="group" aria-label={label} className="mt-5 first:mt-3">
      <div className="mb-1 flex h-5 items-center px-2 text-[12px] font-medium text-ink-3">{label}</div>
      {children}
    </div>
  )
}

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
        "flex h-[30px] w-full items-center gap-[9px] rounded-md pl-2 pr-1.5 text-left text-[14px] transition-colors",
        current ? "bg-frame-active font-medium text-ink" : "text-ink-2 hover:bg-frame-hover",
        FOCUS_INSET,
      )}
      style={{ transitionDuration: "var(--duration-instant)" }}
    >
      <span className={cn("grid size-4 shrink-0 place-items-center", !current && "text-ink-3")}>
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
