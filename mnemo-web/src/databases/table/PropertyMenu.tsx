/** A menu of properties to pick from, opened by the element it wraps. */

import type { ReactNode } from "react"

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { propertyLabel } from "./column-edits"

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
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align={align} className="max-h-[320px] w-[220px]">
        {properties.length === 0 ? <MenuItem disabled>{t("NotesEditor", "DatabaseNoProperties")}</MenuItem> : null}
        {properties.map((property) => (
          <MenuItem key={property.id} icon={specOf(property.type)?.icon} onSelect={() => onPick(property)}>
            {propertyLabel(property, t)}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
