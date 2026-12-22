/** A menu of properties to pick from, opened by the element it wraps. It starts with a search field. */

import { useEffect, useRef, useState, type ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { propertyLabel } from "./column-edits"

function SearchField({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  // The menu puts focus on itself as it opens, after this field mounts.
  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <label className="mx-0.5 mb-1 flex h-8 items-center gap-2 rounded-md border border-line px-2 focus-within:border-accent">
      <AppIcon name="search" size={14} className="shrink-0 text-ink-3" />
      <input
        ref={input}
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingKey(event)) return
          const first = event.currentTarget.closest<HTMLElement>("[role='menu']")?.querySelector<HTMLElement>("[role^='menuitem']:not([data-disabled])")
          if (event.key === "ArrowDown") {
            event.preventDefault()
            first?.focus()
            return
          }
          if (event.key === "Enter") {
            event.preventDefault()
            if (value.trim() !== "") first?.click()
          }
          // The menu would read typed letters as a search for an item and move focus onto it.
          if (event.key !== "Escape") event.stopPropagation()
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}

export function PropertyMenu({
  properties,
  onPick,
  align = "start",
  children,
}: {
  properties: readonly Property[]
  onPick: (property: Property) => void
  align?: "start" | "end"
  /** One element that takes a menu trigger's props. */
  children: ReactNode
}) {
  const t = useT()
  const [query, setQuery] = useState("")
  const needle = query.trim().toLocaleLowerCase()
  const shown = needle === "" ? properties : properties.filter((property) => propertyLabel(property, t).toLocaleLowerCase().includes(needle))
  return (
    <Menu onOpenChange={(open) => (open ? undefined : setQuery(""))}>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="max-h-[320px] w-[220px]">
        <SearchField value={query} label={t("NotesEditor", "DatabasePropertySearch")} onChange={setQuery} />
        {shown.length === 0 ? <MenuItem disabled>{t("NotesEditor", "DatabaseNoProperties")}</MenuItem> : null}
        {shown.map((property) => (
          <MenuItem key={property.id} icon={specOf(property.type)?.icon} onSelect={() => onPick(property)}>
            {propertyLabel(property, t)}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
