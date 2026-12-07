/** The selection bar's "Edit property": picks the property to set on every ticked row. */

import { useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { editKindOf } from "./cell-keys"
import { propertyLabel } from "./column-edits"

export function BulkEditMenu({
  id,
  properties,
  disabled,
  onPick,
}: {
  /** The DOM id of the button, which the property's editor opens under. */
  id: string
  /** The properties of the view, the title left out. */
  properties: readonly Property[]
  /** Every ticked row is in a collapsed group. */
  disabled: boolean
  onPick: (property: Property, buttonId: string) => void
}) {
  const t = useT()
  // An editor opens once the menu has gone: until then a pointer over the fading menu takes focus back,
  // which would close the editor. A checkbox has no editor and is written at once.
  const waiting = useRef<Property | null>(null)
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button id={id} size="sm" disabled={disabled} icon={<AppIcon name="list-filter" size={14} />}>
          {t("NotesEditor", "DatabaseBulkEdit")}
        </Button>
      </MenuTrigger>
      <MenuContent
        align="start"
        className="w-[220px]"
        onCloseAutoFocus={(event) => {
          const property = waiting.current
          if (!property) return
          waiting.current = null
          event.preventDefault()
          onPick(property, id)
        }}
      >
        {properties
          .filter((property) => property.type === "check" || editKindOf(property) !== null)
          .map((property) => (
            <MenuItem
              key={property.id}
              icon={specOf(property.type)?.icon}
              onSelect={() => {
                if (property.type === "check") onPick(property, id)
                else waiting.current = property
              }}
            >
              {propertyLabel(property, t)}
            </MenuItem>
          ))}
      </MenuContent>
    </Menu>
  )
}
