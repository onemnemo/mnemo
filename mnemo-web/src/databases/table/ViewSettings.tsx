/** The settings button on the tab bar and the popover it opens: one list of rows, each a toggle or a panel. */

import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import type { IconName } from "@/components/icon/icon-registry"
import { IconButton } from "@/components/ui/icon-button"
import { HINT_CLASS, ICON_CLASS, itemClass } from "@/components/ui/menu-styles"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { dialog } from "@/stores/dialog"

import type { DatabaseSchema, Property, View } from "../model/schema"
import { propertyLabel, visibleIdsOf } from "./column-edits"
import { EditProperties } from "./EditProperties"
import type { ColumnActions } from "./use-column-actions"

type Panel = "root" | "properties"

/** A row of the root list: it opens a panel or flips a setting. */
interface SettingsRow {
  readonly id: string
  readonly icon: IconName
  readonly label: string
  readonly hint?: string
  readonly panel?: Panel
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

export function ViewSettings({ schema, view, actions }: { schema: DatabaseSchema; view: View; actions: ColumnActions }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState<Panel>("root")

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

  const rows: SettingsRow[] = [
    {
      id: "properties",
      icon: "settings-2",
      label: t("NotesEditor", "DatabaseEditProperties"),
      hint: tPlural(t, "NotesEditor", "DatabasePropertiesShown", visibleIdsOf(view, schema).length),
      panel: "properties",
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
        onOpenChange={(next) => {
          setOpen(next)
          if (next) setPanel("root")
        }}
      >
        <PopoverTrigger asChild>
          <IconButton icon="settings-2" iconSize={15} label={t("NotesEditor", "DatabaseViewSettings")} />
        </PopoverTrigger>
        <PopoverContent align="end" label={t("NotesEditor", "DatabaseViewSettings")} className="w-[264px]">
          {panel === "root" ? (
            <div>
              {rows.map((row) =>
                row.toggle ? (
                  <label key={row.id} className={itemClass()}>
                    <RowLabel row={row} />
                    <Switch checked={row.toggle.checked} onChange={row.toggle.onChange} label={row.label} />
                  </label>
                ) : (
                  <button key={row.id} type="button" onClick={() => row.panel && setPanel(row.panel)} className={`${itemClass()} w-full`}>
                    <RowLabel row={row} />
                    {row.hint ? <span className={HINT_CLASS}>{row.hint}</span> : null}
                    <AppIcon name="chevron-right" size={12} className={ICON_CLASS} />
                  </button>
                ),
              )}
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1 pb-1">
                <IconButton icon="chevron-left" iconSize={14} label={t("Common", "Back")} onClick={() => setPanel("root")} />
                <h3 className="text-[13.5px] font-medium text-ink">{t("NotesEditor", "DatabaseEditProperties")}</h3>
              </div>
              <EditProperties schema={schema} view={view} actions={actions} onDeleteForGood={deleteForGood} />
            </div>
          )}
        </PopoverContent>
      </Popover>
    </>
  )
}
