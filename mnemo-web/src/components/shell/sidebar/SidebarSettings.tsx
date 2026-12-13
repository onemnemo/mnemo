import type { KeyboardEvent } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Checkbox } from "@/components/ui/checkbox"
import { FOCUS_INSET } from "@/components/ui/interaction"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { rovingIndex } from "@/lib/roving"
import { cn } from "@/lib/utils"

import { MODES, type Preferences } from "./navigation"

const LABEL = "px-2.5 pb-1 pt-1.5 text-[12px] font-medium leading-4 text-ink-3"
const ROW = "flex h-[34px] w-full items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-frame-hover"

const LAYOUTS = [
  { value: "compact", namespace: "Settings", label: "Compact", icon: "sidebar/layout-compact" },
  { value: "list", namespace: "Sidebar", label: "List", icon: "sidebar/layout-list" },
  { value: "dropdown", namespace: "Sidebar", label: "Dropdown", icon: "sidebar/layout-dropdown" },
] as const

export function SidebarSettings({ settings, onChange }: {
  settings: Preferences
  onChange: (next: Preferences) => void
}) {
  const t = useT()
  const sb = (key: string) => t("Sidebar", key)
  const { hidden, layout } = settings
  const modules = MODES.slice(1)
  const title = sb("Customize")

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const at = rovingIndex(event.key, LAYOUTS.findIndex(({ value }) => value === layout), LAYOUTS.length)
    if (at === null) return
    event.preventDefault()
    onChange({ ...settings, layout: LAYOUTS[at].value })
    event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')[at]?.focus()
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title}
          title={title}
          className={cn(
            "absolute right-0.5 top-0.5 grid size-7 place-items-center rounded-md text-ink-3 opacity-0 transition-opacity duration-[var(--duration-fast)]",
            "hover:bg-frame-hover hover:text-ink focus-visible:opacity-100 group-hover/view:opacity-100 [@media(hover:none)]:opacity-100",
            "data-[state=open]:bg-frame-active data-[state=open]:opacity-100",
            FOCUS_INSET,
          )}
        >
          <AppIcon name="ellipsis" size={16} />
        </button>
      </PopoverTrigger>
      <PopoverContent label={title} side="right" className="w-[236px] overflow-y-auto p-[5px] text-[13.5px]">
        <div role="radiogroup" aria-label={sb("Layout")}>
          <div className={LABEL}>{sb("Layout")}</div>
          {LAYOUTS.map(({ value, namespace, label, icon }) => {
            const on = value === layout
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                onClick={() => onChange({ ...settings, layout: value })}
                onKeyDown={onKeyDown}
                className={cn(ROW, FOCUS_INSET)}
              >
                <AppIcon name={icon} size={16} className="text-ink-3" />
                <span className="flex-1 truncate">{t(namespace, label)}</span>
                {on && <AppIcon name="common/check" size={16} strokeWidth={2} className="text-ink-2" />}
              </button>
            )
          })}
        </div>
        <div className="-mx-[5px] my-[5px] h-px bg-line" />
        <div role="group" aria-label={sb("Modules")}>
          <div className={LABEL}>{sb("Modules")}</div>
          {modules.map(({ value, icon, label }) => {
            const visible = !hidden.includes(value)
            return (
              <label key={value} className={ROW}>
                <AppIcon name={icon} size={16} className="text-ink-3" />
                <span className="flex-1 truncate">{sb(label)}</span>
                <Checkbox
                  checked={visible}
                  disabled={visible && hidden.length === modules.length - 1}
                  label={sb(label)}
                  onToggle={() => onChange({
                    ...settings,
                    hidden: visible ? [...hidden, value] : hidden.filter((item) => item !== value),
                  })}
                />
              </label>
            )
          })}
        </div>
      </PopoverContent>
    </Popover>
  )
}
