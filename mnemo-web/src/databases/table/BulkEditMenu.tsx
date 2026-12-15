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
  /** DOM id of the button. The property editor opens under it. */
  id: string
  /** The view's properties without the title. */
  properties: readonly Property[]
  /** Every selected row is in a collapsed group. */
  disabled: boolean
  onPick: (property: Property, buttonId: string) => void
}) {
  const t = useT()
  // Open the editor after the menu has closed. A pointer over the fading menu would take focus and close
  // the editor. A checkbox has no editor and is written right away.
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
