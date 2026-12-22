/** The settings button on the tab bar and the popover it opens: one list of rows, each a toggle or a panel. */

import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { IconButton } from "@/components/ui/icon-button"
import { HINT_CLASS, ICON_CLASS, SEPARATOR_CLASS, itemClass } from "@/components/ui/menu-styles"
import { Popover, PopoverContent, PopoverGroupLabel, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"

import { specOf } from "../model/registry"
import type { DatabaseSchema, Property, View } from "../model/schema"
import { propertyLabel, visibleIdsOf } from "./column-edits"
import { EditProperties } from "./EditProperties"
import { pickableProperties } from "./filter-model"
import { MenuTextField } from "./MenuTextField"
import { groupPropertyOf, type ViewGroupResult } from "../view/engine"
import { GroupLabel } from "../layout/GroupHeader"
import { groupLabelText } from "../layout/group-name"
import { LAYOUTS, layoutInfo } from "../layout/layouts"
import { boardColumns, canGroupBoard } from "../board/board-layout"
import type { ColumnActions } from "./use-column-actions"
import type { TabActions } from "./use-tab-actions"
import type { ViewActions } from "./use-view-actions"

/** The popover is not a menu, so no item is ever highlighted by the menu's own state. */
const HOVER = "hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover"

type Panel = "root" | "layout" | "properties" | "group" | "openIn"

const PANEL_TITLE: Record<Exclude<Panel, "root">, string> = {
  layout: "DatabaseSettingsLayout",
  properties: "DatabaseEditProperties",
  group: "DatabaseSettingsGroup",
  openIn: "DatabaseOpenIn",
}

/** A row of the root list: it opens a panel or flips a setting. */
interface SettingsRow {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly hint?: string
  readonly panel?: Exclude<Panel, "root">
  readonly toggle?: { readonly checked: boolean; readonly onChange: (next: boolean) => void }
}

function RowLabel({ row }: { row: SettingsRow }) {
  return (
    <>
      <AppIcon name={row.icon} size={15} className={ICON_CLASS} />
      <span className="flex-1 truncate text-left">{row.label}</span>
    </>
  )
}

/** A choice among several, one of them ticked. */
function ChoiceRow({
  icon,
  label,
  checked,
  disabled,
  hint,
  onSelect,
}: {
  icon?: IconName
  label: string
  checked: boolean
  disabled?: boolean
  hint?: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      disabled={disabled}
      onClick={onSelect}
      className={`${itemClass()} ${HOVER} w-full disabled:pointer-events-none disabled:opacity-45`}
    >
      {icon ? <AppIcon name={icon} size={15} className={ICON_CLASS} /> : null}
      <span className="flex-1 truncate text-left">{label}</span>
      {hint ? <span className={HINT_CLASS}>{hint}</span> : null}
      <span className="grid size-[14px] shrink-0 place-items-center">{checked ? <AppIcon name="check" size={13} className="text-ink-2" /> : null}</span>
    </button>
  )
}

function GroupPanel({ schema, view, groups, viewActions }: { schema: DatabaseSchema; view: View; groups: readonly ViewGroupResult[]; viewActions: ViewActions }) {
  const t = useT()
  const grouped = groupPropertyOf(view, schema)
  // A board always groups, and only by a property its columns can come from.
  const board = view.layout === "board"
  const columns = board && grouped ? boardColumns(groups, grouped) : []
  const pickable = pickableProperties(schema, true).filter((property) => !board || canGroupBoard(property))
  return (
    <div role="group" aria-label={t("NotesEditor", "DatabaseSettingsGroup")}>
      {pickable.map((property) => (
        <ChoiceRow
          key={property.id}
          icon={specOf(property.type)?.icon}
          label={propertyLabel(property, t)}
          checked={grouped?.id === property.id}
          onSelect={() => viewActions.setGroup(property.id)}
        />
      ))}
      <label className={`${itemClass()} mt-1`}>
        <span className="flex-1 truncate">{t("NotesEditor", "DatabaseHideEmptyGroups")}</span>
        <Switch
          checked={view.group?.hideEmpty ?? !board}
          disabled={view.group === undefined}
          onChange={viewActions.setHideEmpty}
          label={t("NotesEditor", "DatabaseHideEmptyGroups")}
        />
      </label>
      {columns.length > 0 ? (
        <>
          <PopoverGroupLabel>{t("NotesEditor", "DatabaseBoardColumns")}</PopoverGroupLabel>
          <ul className="m-0 list-none p-0">
            {columns.map(({ key, group }) => (
              <li key={key} data-board-column={key} className="flex min-h-[30px] items-center gap-2.5 px-2">
                <span className="flex min-w-0 flex-1">
                  <GroupLabel group={group} property={grouped} />
                </span>
                <Switch
                  checked={!view.group?.hidden?.includes(key)}
                  label={t("NotesEditor", "DatabaseShowProperty", { name: groupLabelText(group, grouped, t) })}
                  onChange={(on) => viewActions.setColumnHidden(key, !on)}
                />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {view.group && !board ? (
        <button type="button" onClick={() => viewActions.setGroup(null)} className={`${itemClass()} ${HOVER} w-full`}>
          <AppIcon name="x" size={15} className={ICON_CLASS} />
          <span className="flex-1 truncate text-left">{t("NotesEditor", "DatabaseColumnUngroup")}</span>
        </button>
      ) : null}
    </div>
  )
}

export function ViewSettings({
  schema,
  view,
  groups,
  actions,
  viewActions,
  tabActions,
  viewCount,
  open,
  onOpenChange,
  onSwitchView,
  onDelete,
  onExportCsv,
}: {
  schema: DatabaseSchema
  view: View
  /** The groups the view shows, whose board columns the Group panel turns on and off. */
  groups: readonly ViewGroupResult[]
  actions: ColumnActions
  viewActions: ViewActions
  tabActions: TabActions
  viewCount: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the copy's id once the host has made it. */
  onSwitchView: (viewId: string) => void
  /** Asks, then deletes. */
  onDelete: (viewId: string) => void
  onExportCsv: () => void
}) {
  const t = useT()
  const [panel, setPanel] = useState<Panel>("root")
  // It opens on the list, also when a tab's menu opens it.
  const [shown, setShown] = useState(open)
  if (shown !== open) {
    setShown(open)
    if (open) setPanel("root")
  }

  const deleteForGood = (property: Property) => {
    void dialog
      .confirm({
        title: t("NotesEditor", "DatabaseDeleteForeverTitle", { name: propertyLabel(property, t) }),
        message: t("NotesEditor", "DatabaseDeleteForeverBody"),
        confirmLabel: t("NotesEditor", "DatabaseDeleteForeverConfirm"),
        cancelLabel: t("Common", "Cancel"),
        destructive: true,
      })
      .then((ok) => {
        if (ok) actions.removeForGood(property.id)
      })
  }

  const grouped = groupPropertyOf(view, schema)
  const openInPage = view.openIn === "page"
  const layout = layoutInfo(view.layout)
  const rows: SettingsRow[] = [
    {
      id: "layout",
      icon: layout?.icon ?? "table",
      label: t("NotesEditor", "DatabaseSettingsLayout"),
      ...(layout ? { hint: t("NotesEditor", layout.layoutKey) } : {}),
      panel: "layout",
    },
    {
      id: "properties",
      icon: "settings-2",
      label: t("NotesEditor", "DatabaseEditProperties"),
      hint: tPlural(t, "NotesEditor", "DatabasePropertiesShown", visibleIdsOf(view, schema).length),
      panel: "properties",
    },
    {
      id: "group",
      icon: "layers",
      label: t("NotesEditor", "DatabaseSettingsGroup"),
      hint: grouped ? propertyLabel(grouped, t) : t("NotesEditor", "DatabaseGroupOff"),
      panel: "group",
    },
    {
      id: "openIn",
      icon: "panel-right",
      label: t("NotesEditor", "DatabaseOpenIn"),
      hint: t("NotesEditor", openInPage ? "DatabaseOpenInPage" : "DatabaseOpenInPeek"),
      panel: "openIn",
    },
    {
      id: "showIcon",
      icon: "file-text",
      label: t("NotesEditor", "DatabaseShowPageIcon"),
      toggle: { checked: view.showIcon !== false, onChange: actions.setShowIcon },
    },
  ]

  return (
    <>
      <Popover
        open={open}
        onOpenChange={onOpenChange}
      >
        <PopoverTrigger asChild>
          <IconButton icon="settings-2" iconSize={16} label={t("NotesEditor", "DatabaseViewSettings")} />
        </PopoverTrigger>
        <PopoverContent align="end" label={t("NotesEditor", "DatabaseViewSettings")} className="scroll-thin w-[264px] overflow-y-auto">
          {panel === "root" ? (
            <div>
              <MenuTextField
                key={view.id}
                initial={view.name ?? ""}
                label={t("NotesEditor", "DatabaseViewName")}
                placeholder={t("NotesEditor", layout?.viewKey ?? "DatabaseViewUntitled")}
                onCommit={(name) => tabActions.rename(view.id, name)}
              />
              {rows.map((row) =>
                row.toggle ? (
                  <label key={row.id} className={itemClass()}>
                    <RowLabel row={row} />
                    <Switch checked={row.toggle.checked} onChange={row.toggle.onChange} label={row.label} />
                  </label>
                ) : (
                  <button key={row.id} type="button" onClick={() => row.panel && setPanel(row.panel)} className={`${itemClass()} ${HOVER} w-full`}>
                    <RowLabel row={row} />
                    {row.hint ? <span className={HINT_CLASS}>{row.hint}</span> : null}
                    <AppIcon name="chevron-right" size={12} className={ICON_CLASS} />
                  </button>
                ),
              )}
              {view.layout === "table" && Object.keys(view.widths ?? {}).length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    actions.resetWidths()
                  }}
                  className={`${itemClass()} ${HOVER} w-full`}
                >
                  <AppIcon name="notes/width" size={15} className={ICON_CLASS} />
                  <span className="flex-1 truncate text-left">{t("NotesEditor", "DatabaseResetWidths")}</span>
                </button>
              ) : null}
              <div role="separator" className={SEPARATOR_CLASS} />
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  void tabActions.duplicate(view.id).then((id) => {
                    if (id !== null) onSwitchView(id)
                  })
                }}
                className={`${itemClass()} ${HOVER} w-full`}
              >
                <AppIcon name="copy" size={15} className={ICON_CLASS} />
                <span className="flex-1 truncate text-left">{t("NotesEditor", "DatabaseDuplicateView")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false)
                  onExportCsv()
                }}
                className={`${itemClass()} ${HOVER} w-full`}
              >
                <AppIcon name="download" size={15} className={ICON_CLASS} />
                <span className="flex-1 truncate text-left">{t("NotesEditor", "DatabaseExportCsv")}</span>
              </button>
              <button type="button" disabled={viewCount <= 1} onClick={() => {
                onOpenChange(false)
                onDelete(view.id)
              }} className={`${itemClass(true)} w-full hover:bg-danger-wash disabled:pointer-events-none disabled:opacity-45`}>
                <AppIcon name="trash-2" size={15} />
                <span className="flex-1 truncate text-left">{t("NotesEditor", "DatabaseDeleteView")}</span>
              </button>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1 pb-1">
                <IconButton icon="chevron-left" iconSize={14} label={t("Common", "Back")} onClick={() => setPanel("root")} />
                <h3 className="text-[13.5px] font-medium text-ink">{t("NotesEditor", PANEL_TITLE[panel])}</h3>
              </div>
              {panel === "properties" ? <EditProperties schema={schema} view={view} actions={actions} onDeleteForGood={deleteForGood} /> : null}
              {panel === "group" ? <GroupPanel schema={schema} view={view} groups={groups} viewActions={viewActions} /> : null}
              {panel === "layout" ? (
                <div role="group" aria-label={t("NotesEditor", "DatabaseSettingsLayout")}>
                  {LAYOUTS.map((info) => (
                    <ChoiceRow
                      key={info.id}
                      icon={info.icon}
                      label={t("NotesEditor", info.layoutKey)}
                      checked={view.layout === info.id}
                      onSelect={() => viewActions.setLayout(info.id)}
                    />
                  ))}
                </div>
              ) : null}
              {panel === "openIn" ? (
                <div role="group" aria-label={t("NotesEditor", "DatabaseOpenIn")}>
                  <ChoiceRow icon="panel-right" label={t("NotesEditor", "DatabaseOpenInPeek")} checked={!openInPage} onSelect={() => viewActions.setOpenIn("peek")} />
                  <ChoiceRow icon="file-text" label={t("NotesEditor", "DatabaseOpenInPage")} checked={openInPage} onSelect={() => viewActions.setOpenIn("page")} />
                </div>
              ) : null}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
