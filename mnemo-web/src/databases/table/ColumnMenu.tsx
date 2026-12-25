/** The menu a column header opens: a name field, then the column's actions in three groups. */

import { useEffect, useRef, type RefObject } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { MenuCheckItem, MenuContent, MenuItem, MenuSeparator, MenuSubMenu } from "@/components/ui/menu"
import { useOpenAfterMenu } from "@/components/ui/menu-focus"
import type { EditDatabasePropertyDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"

import { specOf } from "../model/registry"
import type { Property, View } from "../model/schema"
import { calcLabelKey, calculationsFor, TYPE_CHOICES } from "./column-edits"
import { MenuTextField } from "./MenuTextField"
import { PropertySettingsMenu } from "./PropertySettings"
import type { ColumnActions } from "./use-column-actions"

/** The longest description the host takes. */
const MAX_DESCRIPTION = 280

/** The draft of the name field, or null when there is nothing to write. The header reads it as the menu closes. */
export type NameDraft = RefObject<string | null>

export function NameField({
  property,
  draft,
  onType,
  onBlur,
  onEnter,
}: {
  property: Property
  draft: NameDraft
  onType: (value: string) => void
  onBlur: () => void
  onEnter: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const spec = specOf(property.type)

  // The menu puts focus on itself as it opens, after this field mounts.
  useEffect(() => {
    const timer = window.setTimeout(() => input.current?.select(), 0)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <label className="mx-0.5 mb-1 flex h-8 items-center gap-2 rounded-md border border-line px-2 focus-within:border-accent">
      {spec ? <AppIcon name={spec.icon} size={15} className="shrink-0 text-ink-3" /> : null}
      <input
        ref={input}
        defaultValue={property.name ?? ""}
        maxLength={200}
        aria-label={t("NotesEditor", "DatabaseColumnName")}
        placeholder={spec ? t("NotesEditor", spec.labelKey) : ""}
        onChange={(event) => {
          draft.current = event.target.value
          onType(event.target.value)
        }}
        onBlur={onBlur}
        onKeyDown={(event) => {
          // The menu would read typed letters as a search for an item and move focus onto it.
          event.stopPropagation()
          if (isComposingKey(event)) return
          if (event.key === "Enter") {
            event.preventDefault()
            onEnter()
          } else if (event.key === "ArrowDown") {
            event.preventDefault()
            event.currentTarget.closest<HTMLElement>("[role='menu']")?.querySelector<HTMLElement>("[role^='menuitem']")?.focus()
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}

/** The type list, the settings of the type the property has, and its description. */
export function TypeItems({
  property,
  onChangeType,
  onSettings,
}: {
  property: Property
  onChangeType: (type: string) => void
  onSettings: (change: EditDatabasePropertyDto) => void
}) {
  const t = useT()
  return (
    <>
      <MenuSubMenu label={t("NotesEditor", "DatabaseColumnChangeType")} icon="refresh-cw">
        {TYPE_CHOICES.map((type) => {
          const choice = specOf(type)
          return choice ? (
            <MenuCheckItem
              key={type}
              icon={choice.icon}
              checked={type === property.type}
              onSelect={() => {
                if (type !== property.type) onChangeType(type)
              }}
            >
              {t("NotesEditor", choice.labelKey)}
            </MenuCheckItem>
          ) : null
        })}
      </MenuSubMenu>
      <PropertySettingsMenu property={property} onEdit={onSettings} />
      <MenuSubMenu label={t("NotesEditor", "DatabasePropertyDescription")} icon="info">
        <div className="w-[280px]">
          <MenuTextField
            initial={property.description ?? ""}
            label={t("NotesEditor", "DatabasePropertyDescription")}
            placeholder={t("NotesEditor", "DatabasePropertyDescriptionExample")}
            maxLength={MAX_DESCRIPTION}
            onCommit={(text) => onSettings(text === "" ? { clear: ["description"] } : { set: { description: text } })}
          />
        </div>
      </MenuSubMenu>
    </>
  )
}

export function ColumnMenuContent({
  property,
  view,
  actions,
  draft,
  commitName,
  onType,
  onNameEnter,
  onChangeType,
  onInsert,
  onFilter,
  onGroup,
  opensField,
}: {
  property: Property
  view: View
  actions: ColumnActions
  draft: NameDraft
  commitName: () => void
  /** The name field changed: the header shows the text as it is typed. */
  onType: (value: string) => void
  /** Return in the name field: write the name and keep the menu open. */
  onNameEnter: () => void
  /** The header decides between changing at once and asking first; true when it asked. */
  onChangeType: (type: string) => boolean
  onInsert: (side: "left" | "right") => void
  /** Adds a filter on this property and opens it; absent when the view cannot take one. */
  onFilter?: () => void
  onGroup?: (propertyId: string | null) => void
  /** Set when the chosen item opens a dialog. */
  opensField: RefObject<boolean>
}) {
  const t = useT()
  const label = (key: string) => t("NotesEditor", key)
  const isTitle = property.type === "title"
  const spec = specOf(property.type)
  const chosenCalc = view.calcs?.[property.id]
  const grouped = view.group?.propertyId === property.id
  const panel = useRef<() => void>(() => undefined)
  const { choose, opensDialog } = useOpenAfterMenu(() => panel.current())
  const opens = (run: () => void) => () => {
    panel.current = run
    choose()
  }

  return (
    <MenuContent
      className="w-[244px]"
      opensDialog={() => opensDialog() || opensField.current}
      onEscapeKeyDown={() => {
        draft.current = null
      }}
    >
      <NameField property={property} draft={draft} onType={onType} onBlur={commitName} onEnter={onNameEnter} />
      {!isTitle && spec ? (
        <>
          <TypeItems
            property={property}
            onChangeType={(type) => {
              opensField.current = onChangeType(type)
            }}
            onSettings={(change) => actions.settings(property.id, change)}
          />
          <MenuSeparator />
        </>
      ) : null}
      {spec && onFilter ? (
        <MenuItem icon="list-filter" onSelect={opens(onFilter)}>
          {label("DatabaseColumnFilter")}
        </MenuItem>
      ) : null}
      <MenuItem icon="arrow-up" onSelect={() => actions.sort(property.id, "asc")}>
        {label("DatabaseColumnSortAscending")}
      </MenuItem>
      <MenuItem icon="arrow-down" onSelect={() => actions.sort(property.id, "desc")}>
        {label("DatabaseColumnSortDescending")}
      </MenuItem>
      {spec?.groupable && onGroup ? (
        <MenuItem icon="layers" onSelect={() => onGroup(grouped ? null : property.id)}>
          {label(grouped ? "DatabaseColumnUngroup" : "DatabaseColumnGroup")}
        </MenuItem>
      ) : null}
      <MenuSubMenu label={label("DatabaseColumnCalculate")} icon="sigma">
        <MenuCheckItem checked={chosenCalc === undefined} onSelect={() => actions.calculate(property.id, null)}>
          {label("DatabaseCalcNone")}
        </MenuCheckItem>
        {calculationsFor(property).map((calc) => (
          <MenuCheckItem key={calc} checked={chosenCalc === calc} onSelect={() => actions.calculate(property.id, calc)}>
            {label(calcLabelKey(calc))}
          </MenuCheckItem>
        ))}
      </MenuSubMenu>
      <MenuSeparator />
      {!isTitle ? (
        <MenuItem icon="eye-off" onSelect={() => actions.hide(property.id)}>
          {label("DatabaseColumnHide")}
        </MenuItem>
      ) : null}
      {!isTitle ? (
        <MenuItem icon="arrow-left-to-line" onSelect={opens(() => onInsert("left"))}>
          {label("DatabaseColumnInsertLeft")}
        </MenuItem>
      ) : null}
      <MenuItem icon="arrow-right-to-line" onSelect={opens(() => onInsert("right"))}>
        {label("DatabaseColumnInsertRight")}
      </MenuItem>
      {!isTitle ? (
        <>
          <MenuSeparator />
          {spec ? (
            <MenuItem icon="copy" onSelect={() => actions.duplicate(property.id, view.id)}>
              {label("DatabaseRowDuplicate")}
            </MenuItem>
          ) : null}
          <MenuItem icon="trash-2" danger onSelect={() => actions.remove(property.id)}>
            {label("DatabaseColumnDelete")}
          </MenuItem>
        </>
      ) : null}
    </MenuContent>
  )
}
