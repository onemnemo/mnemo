/** The editor of one cell, by its type. The cell it writes to is fixed when it opens. */

import { useContext, useLayoutEffect, useRef, useState } from "react"

import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"
import { saveOnLeave } from "@/lib/leaving"
import { cn } from "@/lib/utils"

import { type CellEditorProps, CellEditingContext, type EditorClose } from "./cell-editing"
import { editKindOf } from "./cell-keys"
import { DatePicker } from "./DatePicker"
import { EditorPanel } from "./EditorPanel"
import { fieldCell, initialText } from "./field-cell"
import { OptionMenu } from "./OptionMenu"
import { ROW_HEIGHT } from "./use-window"

/** Text, number, URL, email and phone: a field over the cell that grows down for long text. */
function FieldEditor({ gridId, cellDomId, row, property, locale, beside = false, wide = false, seed, commit, onClose }: CellEditorProps) {
  const t = useT()
  const editing = useContext(CellEditingContext)
  // An empty seed (an input method starting) keeps the value, selected, for the composition to replace.
  const [value, setValue] = useState(() => (seed ? seed : initialText(row, property, locale)))
  const original = useRef(seed ? "" : value)
  const selectAll = seed === ""
  const rowId = row.noteId
  const propertyId = property.id

  // The write goes to the cell the editor opened on, whatever the grid's active cell is when it runs.
  useLayoutEffect(() => {
    const run = () => {
      if (!seed && value === original.current) return
      const next = fieldCell(property, value, locale)
      if (next !== undefined) editing?.writes.write(rowId, propertyId, next)
    }
    commit.current = run
    const forget = saveOnLeave(run)
    return () => {
      forget()
      if (commit.current === run) commit.current = null
    }
  })

  return (
    <EditorPanel
      gridId={gridId}
      cellDomId={cellDomId}
      onClose={onClose}
      cover={!beside}
      keepPlace={beside}
      label={t("NotesEditor", "DatabaseCellEdit")}
      className={
        beside
          ? "w-[280px] max-w-[calc(100vw-16px)] rounded-pop p-0 data-[state=open]:animate-none"
          : cn(
              "w-[max(var(--radix-popper-anchor-width),240px)] rounded-pop p-0 data-[state=open]:animate-none",
              wide ? "max-w-[calc(100vw-16px)]" : "max-w-[min(480px,calc(100vw-16px))]",
            )
      }
    >
      <FieldInput
        value={value}
        multiline={property.type === "text"}
        selectAll={selectAll}
        label={property.name ?? t("NotesEditor", "DatabaseCellEdit")}
        onChange={setValue}
        onClose={onClose}
      />
    </EditorPanel>
  )
}

/** The field itself. Its own effects run once the panel's portal has put it in the page, a commit after the editor. */
export function FieldInput({
  value,
  multiline,
  selectAll,
  label,
  placeholder,
  invalid,
  onChange,
  onKeyDown,
  onClose,
}: {
  value: string
  multiline: boolean
  selectAll: boolean
  label: string
  placeholder?: string
  invalid?: boolean
  onChange: (value: string) => void
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void
  onClose: (how: EditorClose) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.focus({ preventScroll: true })
    if (selectAll) element.select()
    else element.setSelectionRange(element.value.length, element.value.length)
  }, [selectAll])

  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    element.style.height = "0px"
    element.style.height = `${String(Math.max(ROW_HEIGHT, element.scrollHeight))}px`
  }, [value])

  return (
    <textarea
      ref={field}
      value={value}
      rows={1}
      spellCheck={multiline}
      aria-label={label}
      aria-invalid={invalid || undefined}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (isComposingKey(event)) return
        onKeyDown?.(event)
        if (event.defaultPrevented) return
        if (event.key === "Enter") {
          // Shift+Return breaks the line in a text cell; Return closes every field.
          if (event.shiftKey && multiline) return
          event.preventDefault()
          event.stopPropagation()
          onClose("enter")
        } else if (event.key === "Tab") {
          event.preventDefault()
          event.stopPropagation()
          onClose(event.shiftKey ? "shift-tab" : "tab")
        }
      }}
      className="block w-full resize-none overflow-hidden bg-transparent px-2.5 py-[9px] text-[15px] leading-5 text-ink outline-none placeholder:text-ink-3 [overflow-wrap:anywhere]"
    />
  )
}

/** The editor for the cell's type, or nothing for a type that has none. */
export function CellEditor(props: CellEditorProps) {
  const kind = editKindOf(props.property)
  if (kind === "field") return <FieldEditor {...props} />
  if (kind === "menu") return <OptionMenu {...props} />
  if (kind === "date") return <DatePicker {...props} />
  return null
}
