/** The menu of a board card or a list row: the table's row verbs, Rename, and Edit property for this one row. */

import type { ReactNode } from "react"

import { ContextMenuItem, ContextMenuSeparator, ContextMenuSubMenu } from "@/components/ui/context-menu"
import { MenuItem, MenuSeparator, MenuSubMenu } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { specOf } from "../model/registry"
import type { Property } from "../model/schema"
import { propertyLabel } from "../table/column-edits"
import { rowMenuEntries, type RowOps } from "../table/row-menu"

export function ItemMenuItems({
  rowId,
  ops,
  properties,
  onRename,
  onEditProperty,
  variant,
}: {
  rowId: string
  ops: RowOps
  /** The properties Edit property lists, from `editableProperties`. */
  properties: readonly Property[]
  onRename: (rowId: string) => void
  onEditProperty: (rowId: string, propertyId: string) => void
  variant: "menu" | "context"
}): ReactNode {
  const t = useT()
  const Item = variant === "menu" ? MenuItem : ContextMenuItem
  const Separator = variant === "menu" ? MenuSeparator : ContextMenuSeparator
  const Sub = variant === "menu" ? MenuSubMenu : ContextMenuSubMenu
  const entries = rowMenuEntries(t, rowId, ops)
  const nodes: ReactNode[] = []
  for (const entry of entries) {
    if (entry.kind === "separator") {
      nodes.push(<Separator key={entry.id} />)
      if (entry.id === "after-open") {
        nodes.push(
          <Item key="rename" icon="pencil" onSelect={() => onRename(rowId)}>
            {t("NotesEditor", "DatabaseRowRename")}
          </Item>,
        )
        if (properties.length > 0) {
          nodes.push(
            <Sub key="edit-property" icon="settings-2" label={t("NotesEditor", "DatabaseColumnEditProperty")}>
              {properties.map((property) => (
                <Item key={property.id} icon={specOf(property.type)?.icon} onSelect={() => onEditProperty(rowId, property.id)}>
                  {propertyLabel(property, t)}
                </Item>
              ))}
            </Sub>,
          )
        }
        nodes.push(<Separator key="after-edit" />)
      }
      continue
    }
    nodes.push(
      <Item key={entry.id} icon={entry.icon} danger={entry.danger} onSelect={entry.run}>
        {entry.label}
      </Item>,
    )
  }
  return nodes
}
