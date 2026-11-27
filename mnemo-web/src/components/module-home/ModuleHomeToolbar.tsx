import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/menu"
import { ModuleHomeViewSwitch } from "./ModuleHomeViewSwitch"

/** The label that names a list on a module home, shared by the toolbar and the strips above it. */
export const MODULE_HOME_SECTION_LABEL = "text-[13px] font-semibold text-ink"

/** One control on the toolbar that picks among a few options, such as the sort order or the layout. */
export interface ModuleHomeChoice<T extends string> {
  /** The trigger text or accessible name, for example "Sort: Edited" or "Layout". */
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
  sort: ModuleHomeChoice<S>
  view?: ModuleHomeChoice<V>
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

      {view ? <ModuleHomeViewSwitch view={view} /> : null}
    </div>
  )
}
