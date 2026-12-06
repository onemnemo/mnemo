/** The Edit properties panel: show or hide each column of this view, restore deleted properties or delete them for good. */

import { AppIcon } from "@/components/icon/AppIcon"
import { IconButton } from "@/components/ui/icon-button"
import { PopoverGroupLabel } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/i18n/useT"

import { specOf } from "../model/registry"
import { liveProperties, type DatabaseSchema, type Property, type View } from "../model/schema"
import { deletedPropertiesOf, propertyLabel, visibleIdsOf } from "./column-edits"
import type { ColumnActions } from "./use-column-actions"

function PropertyIcon({ property }: { property: Property }) {
  const spec = specOf(property.type)
  return spec ? <AppIcon name={spec.icon} size={15} className="shrink-0 text-ink-3" /> : <span className="size-[15px] shrink-0" />
}

/** The question before a permanent delete is the caller's, since this panel closes when the dialog takes focus. */
export function EditProperties({
  schema,
  view,
  actions,
  onDeleteForGood,
}: {
  schema: DatabaseSchema
  view: View
  actions: ColumnActions
  onDeleteForGood: (property: Property) => void
}) {
  const t = useT()

  const shownIds = visibleIdsOf(view, schema)
  const shown = new Set(shownIds)
  const live = liveProperties(schema)
  const byId = new Map(live.map((property) => [property.id, property]))
  const ordered = [
    ...shownIds.flatMap((id) => byId.get(id) ?? []),
    ...live.filter((property) => !shown.has(property.id)),
  ]
  const deleted = deletedPropertiesOf(schema)

  return (
    <div>
      <ul className="m-0 list-none p-0">
        {ordered.map((property) => {
          const on = shown.has(property.id)
          const name = propertyLabel(property, t)
          return (
            <li key={property.id} data-property-id={property.id} className="flex min-h-[30px] items-center gap-2.5 rounded-md px-2 text-[13.5px] text-ink-2">
              <PropertyIcon property={property} />
              <span className="flex-1 truncate">{name}</span>
              <Switch
                checked={on}
                disabled={property.type === "title"}
                label={t("NotesEditor", "DatabaseShowProperty", { name })}
                onChange={(next) => (next ? actions.show(property.id) : actions.hide(property.id))}
              />
            </li>
          )
        })}
      </ul>
      {deleted.length > 0 ? (
        <>
          <PopoverGroupLabel>{t("NotesEditor", "DatabasePropertiesDeleted")}</PopoverGroupLabel>
          <ul className="m-0 list-none p-0">
            {deleted.map((property) => {
              const name = propertyLabel(property, t)
              return (
                <li key={property.id} data-deleted-property-id={property.id} className="flex min-h-[30px] items-center gap-1 rounded-md pl-2 text-[13.5px] text-ink-3">
                  <PropertyIcon property={property} />
                  <span className="ml-1.5 flex-1 truncate">{name}</span>
                  <IconButton
                    icon="rotate-ccw"
                    iconSize={14}
                    label={t("NotesEditor", "DatabasePropertyRestore", { name })}
                    onClick={() => actions.restore(property.id)}
                  />
                  <IconButton
                    icon="trash-2"
                    iconSize={14}
                    label={t("NotesEditor", "DatabasePropertyDeleteForever", { name })}
                    onClick={() => onDeleteForGood(property)}
                  />
                </li>
              )
            })}
          </ul>
        </>
      ) : null}
    </div>
  )
}
