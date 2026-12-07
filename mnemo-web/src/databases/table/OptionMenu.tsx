/**
 * The menu of a select, multi-select or status cell: a search field, the options, and "Create" for a
 * name no option has. Each option has a "..." menu to rename, delete, move and colour it.
 */

import { type KeyboardEvent, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuCheckItem, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuSubMenu, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { toast } from "@/stores/toast"

import { useAddDatabaseOption, useEditDatabaseOption, useEditDatabaseProperty, useMoveDatabaseOption } from "../api"
import { attachToast, newestEntryId, undo } from "../history"
import { read } from "../model/registry"
import { decodeSchema, propertyById, type Property, type SelectOption } from "../model/schema"
import { EditorPanel } from "./EditorPanel"
import { OptionPill } from "./CellView"
import { type CellEditorProps, CellEditingContext } from "./cell-editing"
import { hueOf } from "./option-tint"
import {
  addedOptionId,
  COLOR_CHOICES,
  colorOf,
  liveOptions,
  matchOptions,
  moveTarget,
  nameToCreate,
  nextColor,
  type StatusGroup,
  statusDefaultId,
  statusGroupOf,
} from "./option-list"
import { STATUS_GLYPH } from "./status-glyph"

const GROUP_LABEL: Readonly<Record<StatusGroup, string>> = {
  todo: "DatabaseStatusGroupTodo",
  doing: "DatabaseStatusGroupDoing",
  done: "DatabaseStatusGroupDone",
}

/** The option ids the cell holds now. */
function chosenOf(row: CellEditorProps["row"], property: Property): string[] {
  const cell = read(row, property)
  if (cell?.kind === "option") return cell.optionId === "" ? [] : [cell.optionId]
  if (cell?.kind === "multi") return [...cell.optionIds]
  return []
}

/** An option as the cell draws it: its pill, with the group glyph first for status. */
export function OptionChip({ property, option }: { property: Property; option: SelectOption }) {
  const glyph = property.type === "status" ? STATUS_GLYPH[statusGroupOf(option)] : undefined
  return <OptionPill name={option.name ?? ""} color={option.color} glyph={glyph} />
}

export function OptionMenu({ gridId, cellDomId, row, property, seed, beside, onClose }: CellEditorProps) {
  const t = useT()
  const editing = useContext(CellEditingContext)
  const addOption = useAddDatabaseOption()
  const [query, setQuery] = useState(seed ?? "")
  const [picked, setPicked] = useState(() => chosenOf(row, property))
  // Over several rows a multi-select reads what they all hold, which each write changes.
  const bulkMulti = editing?.bulk?.multi
  const chosen = bulkMulti ? bulkMulti.chosen : picked
  const [highlight, setHighlight] = useState(0)
  // The option whose "..." menu is open. ArrowRight opens it for the highlighted row.
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const rowId = row.noteId
  const propertyId = property.id
  const databaseId = editing?.databaseId ?? ""
  const multi = property.type === "multi"

  const { shown, total } = matchOptions(property, query)
  const create = nameToCreate(property, query)
  const count = shown.length + (create === null ? 0 : 1)
  const at = Math.min(highlight, Math.max(0, count - 1))

  // Read by a create that answers after later picks, so it adds to what the cell holds by then.
  const chosenRef = useRef<readonly string[]>(chosen)
  if (bulkMulti) chosenRef.current = bulkMulti.chosen
  const write = (ids: string[]) => {
    const before = chosenRef.current
    chosenRef.current = ids
    if (bulkMulti) {
      for (const id of ids) if (!before.includes(id)) bulkMulti.toggle(id, true)
      for (const id of before) if (!ids.includes(id)) bulkMulti.toggle(id, false)
      return
    }
    setPicked(ids)
    if (!editing) return
    if (ids.length === 0) editing.writes.write(rowId, propertyId, null)
    else if (multi) editing.writes.write(rowId, propertyId, { kind: "multi", optionIds: ids })
    else editing.writes.write(rowId, propertyId, { kind: "option", tag: property.type === "status" ? "status" : "select", optionId: ids[0] })
  }

  const pick = (optionId: string) => {
    const current = chosenRef.current
    if (multi) {
      write(current.includes(optionId) ? current.filter((id) => id !== optionId) : [...current, optionId])
      setQuery("")
      setHighlight(0)
      return
    }
    // Picking the chosen select option takes it off; a status always holds one.
    if (current[0] === optionId) {
      if (property.type !== "status") write([])
    } else write([optionId])
    onClose("enter")
  }

  // A select closes at once and takes the option when the host has added it; a multi stays open.
  const createOption = (name: string) => {
    const last = liveOptions(property).at(-1)
    // The promise, not a mutate callback: those are dropped once the menu has closed.
    addOption
      .mutateAsync({ databaseId, propertyId, name, color: nextColor(property), afterOptionId: last?.id ?? null })
      .then((database) => {
        const id = addedOptionId(property, propertyById(decodeSchema(database), propertyId), name)
        if (id !== null) write(multi ? [...chosenRef.current, id] : [id])
      })
      .catch(() => undefined)
    if (multi) {
      setQuery("")
      setHighlight(0)
    } else onClose("enter")
  }

  const run = (index: number) => {
    if (index < shown.length) pick(shown[index].id)
    else if (create !== null) createOption(create)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault()
      if (count > 0) setHighlight((at + (event.key === "ArrowDown" ? 1 : count - 1)) % count)
    } else if (event.key === "Enter") {
      event.preventDefault()
      if (count > 0) run(at)
      else onClose("enter")
    } else if (event.key === "Tab") {
      event.preventDefault()
      onClose(event.shiftKey ? "shift-tab" : "tab")
    } else if (event.key === "ArrowRight" && shown[at] && event.currentTarget.selectionStart === query.length) {
      event.preventDefault()
      setMenuFor(shown[at].id)
    } else if (event.key === "Backspace" && query === "" && multi) {
      // The last chip shown: an option deleted since stays in the cell for its Undo.
      const shownIds = new Set(liveOptions(property).map((option) => option.id))
      const last = chosenRef.current.findLast((id) => shownIds.has(id))
      if (last === undefined) return
      event.preventDefault()
      write(chosenRef.current.filter((id) => id !== last))
    }
  }

  const live = liveOptions(property)
  const chosenLive = chosen.flatMap((id) => live.find((option) => option.id === id) ?? [])
  const status = property.type === "status"
  let lastGroup: StatusGroup | null = null

  return (
    <EditorPanel
      gridId={gridId}
      cellDomId={cellDomId}
      onClose={onClose}
      cover={!beside}
      keepPlace={beside}
      label={property.name ?? t("NotesEditor", "DatabaseCellEdit")}
      className="w-[max(var(--radix-popper-anchor-width),280px)] max-w-[min(360px,calc(100vw-16px))] rounded-[6px] p-0 data-[state=open]:animate-none"
    >
      <div className="flex min-h-[34px] flex-wrap items-center gap-1 border-b border-line-soft bg-frame-hover px-2 py-1">
        {chosenLive.map((option) => (
          <OptionChip key={option.id} property={property} option={option} />
        ))}
        <SearchInput
          inputRef={searchRef}
          value={query}
          placeholder={chosenLive.length === 0 ? t("NotesEditor", "DatabaseOptionSearch") : ""}
          label={t("NotesEditor", "DatabaseOptionSearch")}
          onChange={(value) => {
            setQuery(value)
            setHighlight(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      <div role="listbox" aria-label={property.name ?? ""} aria-multiselectable={multi || undefined} className="max-h-[320px] overflow-y-auto p-1">
        <div className="px-2 pb-1 pt-1.5 text-[12px] text-ink-3">
          {t("NotesEditor", status ? "DatabaseOptionHintStatus" : "DatabaseOptionHint")}
        </div>
        {shown.map((option, index) => {
          const group = status ? statusGroupOf(option) : null
          const heading = group !== null && group !== lastGroup
          lastGroup = group
          return (
            <div key={option.id}>
              {heading && group ? <div className="px-2 pb-1 pt-2 text-[12px] font-medium text-ink-3">{t("NotesEditor", GROUP_LABEL[group])}</div> : null}
              <OptionRow
                property={property}
                option={option}
                chosen={chosen.includes(option.id)}
                mixed={bulkMulti?.some.has(option.id) ?? false}
                highlighted={index === at}
                onHover={() => setHighlight(index)}
                onPick={() => pick(option.id)}
                menuOpen={menuFor === option.id}
                onMenuOpenChange={(open) => setMenuFor(open ? option.id : null)}
                onMenuClosed={() => searchRef.current?.focus({ preventScroll: true })}
              />
            </div>
          )
        })}
        {total > shown.length ? <div className="px-2 py-1 text-[12px] text-ink-3 tabular-nums">{`${String(shown.length)} / ${String(total)}`}</div> : null}
        {create !== null ? (
          <div
            role="option"
            aria-selected={at === shown.length}
            onPointerMove={() => setHighlight(shown.length)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => createOption(create)}
            className={cn("flex min-h-[30px] cursor-pointer items-center gap-2 rounded-md px-2 text-[13.5px] text-ink-2", at === shown.length && "bg-frame-hover text-ink")}
          >
            <span className="shrink-0">{t("NotesEditor", "DatabaseOptionCreate")}</span>
            <OptionPill name={create} color={nextColor(property)} />
          </div>
        ) : null}
        {count === 0 ? <div className="px-2 py-1.5 text-[13.5px] text-ink-3">{t("NotesEditor", "DatabaseOptionNone")}</div> : null}
        {editing?.bulk?.mixed && property.type === "select" && query === "" ? (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              write([])
              onClose("enter")
            }}
            className="flex min-h-[30px] w-full items-center rounded-md px-2 text-left text-[13.5px] text-ink-2 hover:bg-frame-hover hover:text-ink"
          >
            {t("NotesEditor", "DatabaseBulkClear")}
          </button>
        ) : null}
      </div>
    </EditorPanel>
  )
}

/** The search field. It mounts inside the panel's portal, so it can take focus as it appears. */
function SearchInput({
  inputRef: input,
  value,
  placeholder,
  label,
  onChange,
  onKeyDown,
}: {
  inputRef: RefObject<HTMLInputElement | null>
  value: string
  placeholder: string
  label: string
  onChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}) {
  useLayoutEffect(() => {
    const element = input.current
    if (!element) return
    element.focus({ preventScroll: true })
    element.setSelectionRange(element.value.length, element.value.length)
  }, [input])
  return (
    <input
      ref={input}
      value={value}
      placeholder={placeholder}
      aria-label={label}
      spellCheck={false}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={onKeyDown}
      className="h-6 min-w-[60px] flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
    />
  )
}

function OptionRow({
  property,
  option,
  chosen,
  mixed,
  highlighted,
  onHover,
  onPick,
  menuOpen,
  onMenuOpenChange,
  onMenuClosed,
}: {
  property: Property
  option: SelectOption
  chosen: boolean
  /** Only some of the rows being edited hold it. */
  mixed: boolean
  highlighted: boolean
  onHover: () => void
  onPick: () => void
  menuOpen: boolean
  onMenuOpenChange: (open: boolean) => void
  /** Focus goes back to the search field, not the "..." button. */
  onMenuClosed: () => void
}) {
  const t = useT()
  return (
    <div
      role="option"
      aria-selected={chosen}
      // The "..." menu portals out but its events still bubble here through React, and are not the row's.
      onPointerMove={(event) => event.currentTarget.contains(event.target as Node) && onHover()}
      // The search field keeps focus while the pointer picks.
      onMouseDown={(event) => event.currentTarget.contains(event.target as Node) && event.preventDefault()}
      onClick={(event) => event.currentTarget.contains(event.target as Node) && onPick()}
      className={cn("group/option flex min-h-[30px] cursor-pointer items-center gap-2 rounded-md pl-2 pr-1", (highlighted || menuOpen) && "bg-frame-hover")}
    >
      <span className="flex min-w-0 flex-1 items-center">
        <OptionChip property={property} option={option} />
      </span>
      {chosen ? <AppIcon name="common/check" size={13} className="shrink-0 text-ink-2" /> : null}
      {mixed ? (
        <span data-mixed className="flex shrink-0 text-ink-3">
          <AppIcon name="minus" size={13} />
          <span className="sr-only">{t("NotesEditor", "DatabaseBulkMixed")}</span>
        </span>
      ) : null}
      <Menu open={menuOpen} onOpenChange={onMenuOpenChange}>
        <MenuTrigger asChild>
          <button
            type="button"
            aria-label={t("NotesEditor", "DatabaseOptionEdit")}
            title={t("NotesEditor", "DatabaseOptionEdit")}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              "grid size-6 shrink-0 place-items-center rounded-md text-ink-3 hover:bg-frame-active hover:text-ink",
              highlighted || menuOpen ? "visible" : "invisible group-hover/option:visible",
            )}
          >
            <AppIcon name="ellipsis" size={15} />
          </button>
        </MenuTrigger>
        {menuOpen ? <OptionSettings property={property} option={option} onDone={() => onMenuOpenChange(false)} onClosed={onMenuClosed} /> : null}
      </Menu>
    </div>
  )
}

/** The "..." menu of one option. */
function OptionSettings({
  property,
  option,
  onDone,
  onClosed,
}: {
  property: Property
  option: SelectOption
  onDone: () => void
  onClosed: () => void
}) {
  const t = useT()
  const editing = useContext(CellEditingContext)
  const editOption = useEditDatabaseOption()
  const moveOption = useMoveDatabaseOption()
  const editProperty = useEditDatabaseProperty()
  const databaseId = editing?.databaseId ?? ""
  const propertyId = property.id
  const optionId = option.id
  const ids = { databaseId, propertyId, optionId }
  const status = property.type === "status"
  const up = moveTarget(property, optionId, "up")
  const down = moveTarget(property, optionId, "down")
  const isDefault = status && statusDefaultId(property) === optionId
  const color = colorOf(option)

  const remove = () => {
    // The menu closes as Delete is chosen, so the toast hangs on the promise.
    const newestBefore = newestEntryId(databaseId)
    editOption
      .mutateAsync({ ...ids, set: { deleted: true } })
      .then(() => {
        // An answer that recorded nothing leaves an unrelated entry on top, which the toast must not undo.
        const newest = newestEntryId(databaseId)
        const entryId = newest === newestBefore ? null : newest
        const toastId = toast.action(t("NotesEditor", "DatabaseOptionDeleted"), {
          primary: {
            label: t("Common", "Undo"),
            onClick: () => (entryId === null ? editOption.mutate({ ...ids, set: { deleted: false } }) : void undo(databaseId, entryId)),
          },
        })
        if (entryId !== null) attachToast(databaseId, entryId, toastId)
      })
      .catch(() => undefined)
  }

  return (
    <MenuContent
      align="start"
      side="right"
      className="w-[220px]"
      onCloseAutoFocus={(event) => {
        event.preventDefault()
        onClosed()
      }}
    >
      <NameField
        initial={option.name ?? ""}
        onCommit={(name) => {
          if (name !== "" && name !== option.name) editOption.mutate({ ...ids, set: { name } })
        }}
        onEnter={onDone}
      />
      <MenuItem icon="trash-2" onSelect={remove}>
        {t("Common", "Delete")}
      </MenuItem>
      <MenuItem icon="arrow-up" disabled={up === null} onSelect={() => up && moveOption.mutate({ ...ids, ...up })}>
        {t("NotesEditor", "DatabaseOptionMoveUp")}
      </MenuItem>
      <MenuItem icon="arrow-down" disabled={down === null} onSelect={() => down && moveOption.mutate({ ...ids, ...down })}>
        {t("NotesEditor", "DatabaseOptionMoveDown")}
      </MenuItem>
      {status ? (
        <>
          <MenuSubMenu label={t("NotesEditor", "DatabaseOptionGroup")} icon={STATUS_GLYPH[statusGroupOf(option)]}>
            <MenuRadioGroup value={statusGroupOf(option)} onValueChange={(group) => editOption.mutate({ ...ids, set: { group: group as StatusGroup } })}>
              {(["todo", "doing", "done"] as const).map((group) => (
                <MenuRadioItem key={group} value={group} icon={STATUS_GLYPH[group]}>
                  {t("NotesEditor", GROUP_LABEL[group])}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubMenu>
          <MenuCheckItem checked={isDefault} icon="star" onSelect={() => editProperty.mutate({ databaseId, propertyId, set: { default: optionId } })}>
            {t("NotesEditor", "DatabaseOptionSetDefault")}
          </MenuCheckItem>
        </>
      ) : null}
      <MenuSeparator />
      <div className="px-2 pb-1 pt-1.5 text-[11.5px] font-medium text-ink-3">{t("NotesEditor", "DatabaseOptionColors")}</div>
      {COLOR_CHOICES.map((choice) => (
        <MenuCheckItem
          key={choice.id}
          checked={color === choice.id}
          leading={<ColorSwatch color={choice.id} />}
          onSelect={() => editOption.mutate(choice.id === "none" ? { ...ids, clear: ["color"] } : { ...ids, set: { color: choice.id } })}
        >
          {t("NotesEditor", choice.labelKey)}
        </MenuCheckItem>
      ))}
    </MenuContent>
  )
}

function ColorSwatch({ color }: { color: string }) {
  const hue = hueOf(color)
  return hue === null ? (
    <span className="block size-[14px] shrink-0 rounded-[4px] bg-frame-active" />
  ) : (
    <span className="tag-pill block size-[14px] shrink-0 rounded-[4px]" style={{ "--tag-hue": hue } as React.CSSProperties} />
  )
}

function NameField({ initial, onCommit, onEnter }: { initial: string; onCommit: (name: string) => void; onEnter: () => void }) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)
  const value = useRef(initial)
  const sent = useRef(initial)
  const commit = () => {
    const name = value.current.trim()
    if (name === sent.current) return
    sent.current = name
    onCommit(name)
  }
  // The menu puts focus on itself as it opens, after this field mounts.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      input.current?.focus()
      input.current?.select()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [])
  // A press outside closes the menu and removes the field, and blur is not sure to fire on removal.
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(() => () => commitRef.current(), [])
  return (
    <label className="mx-0.5 mb-1 flex h-8 items-center rounded-md border border-line px-2 focus-within:border-accent">
      <input
        ref={input}
        defaultValue={initial}
        maxLength={200}
        aria-label={t("NotesEditor", "DatabaseOptionName")}
        onChange={(event) => {
          value.current = event.target.value
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          // The menu would read typed letters as a search for an item and move focus onto it.
          event.stopPropagation()
          if (event.key === "Enter") {
            event.preventDefault()
            commit()
            onEnter()
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}
