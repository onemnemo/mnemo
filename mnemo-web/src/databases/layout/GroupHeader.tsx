/** The header of a group of rows, shared by the table and the list. */

import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import type { Property } from "../model/schema"
import type { ViewGroupResult } from "../view/engine"
import { OptionPill } from "../table/CellView"
import { propertyLabel } from "../table/column-edits"
import { optionOf } from "../table/option-tint"
import { ROW_HEIGHT } from "../table/use-window"

/** The name of a group: its option as a pill, its box state, or its value. */
export function GroupLabel({ group, property }: { group: ViewGroupResult; property: Property | undefined }) {
  const t = useT()
  if (group.key === "check:true" || group.key === "check:false") {
    return <OptionPill name={t("NotesEditor", group.key === "check:true" ? "DatabaseChecked" : "DatabaseUnchecked")} color={undefined} />
  }
  const option = group.key.startsWith("opt:") && property ? optionOf(property, group.key.slice(4)) : undefined
  if (option?.name) return <OptionPill name={option.name} color={option.color} />
  if (group.label !== undefined) return <span className="min-w-0 truncate text-[13.5px] font-medium text-ink">{group.label}</span>
  if (group.key === "none" && property) return <OptionPill name={t("NotesEditor", "DatabaseGroupNoneNamed", { name: propertyLabel(property, t) })} color={undefined} />
  return <OptionPill name={t("NotesEditor", "DatabaseGroupNone")} color={undefined} />
}

/** The header row of a group: collapse toggle, name, count, and on hover add and the group menu. */
export function GroupHeader({
  group,
  collapsed,
  property,
  width,
  editable,
  onToggle,
  onCreate,
  onSetAll,
  onEnter,
}: {
  group: ViewGroupResult
  collapsed: boolean
  property: Property | undefined
  /** The table passes its own width so the rule runs under every column; a list fills its width. */
  width?: number
  editable: boolean
  onToggle: (key: string) => void
  onCreate: (groupKey: string) => void
  onSetAll: (collapse: boolean) => void
  onEnter: () => void
}) {
  const t = useT()
  return (
    <div
      role="row"
      data-group-key={group.key}
      onPointerEnter={onEnter}
      style={{ height: ROW_HEIGHT, width }}
      className="group/group flex border-b border-line hover:bg-frame-hover"
    >
      <div role="gridcell" className="flex items-center gap-1.5 pl-0.5">
        <IconButton
          icon={collapsed ? "chevron-right" : "chevron-down"}
          iconSize={14}
          label={t("NotesEditor", collapsed ? "DatabaseGroupExpand" : "DatabaseGroupCollapse")}
          aria-expanded={!collapsed}
          className="p-1"
          onClick={() => onToggle(group.key)}
        />
        <GroupLabel group={group} property={property} />
        <span className="text-[13px] tabular-nums text-ink-3">{group.rows.length}</span>
        {editable ? (
          <span className="flex items-center opacity-0 transition-opacity duration-[var(--duration-fast)] focus-within:opacity-100 group-hover/group:opacity-100 has-[[data-state=open]]:opacity-100">
            <IconButton
              icon="plus"
              iconSize={14}
              label={t("NotesEditor", "DatabaseGroupAddRow")}
              className="p-1"
              onClick={() => onCreate(group.key)}
            />
            <Menu>
              <MenuTrigger asChild>
                <IconButton icon="ellipsis" iconSize={14} label={t("NotesEditor", "DatabaseGroupMore")} className="p-1" />
              </MenuTrigger>
              <MenuContent>
                <MenuItem icon="chevrons-down-up" onSelect={() => onSetAll(true)}>
                  {t("NotesEditor", "DatabaseGroupCollapseAll")}
                </MenuItem>
                <MenuItem icon="chevrons-up-down" onSelect={() => onSetAll(false)}>
                  {t("NotesEditor", "DatabaseGroupExpandAll")}
                </MenuItem>
              </MenuContent>
            </Menu>
          </span>
        ) : null}
      </div>
    </div>
  )
}
