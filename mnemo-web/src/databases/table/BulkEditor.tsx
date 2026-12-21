/** Edits one property on all selected rows and saves them as one batch. */

import { useLayoutEffect, useRef, useState } from "react"

import { useT } from "@/i18n/useT"
import { saveOnLeave } from "@/lib/leaving"
import { toast } from "@/stores/toast"

import type { DatabaseRow } from "../api"
import { read } from "../model/registry"
import type { Property } from "../model/schema"
import { bulkAnswer, sharedCell, type BulkEdit } from "./bulk-edit"
import { CellEditingContext, type CellEditing, type EditorClose, type EditorCommit } from "./cell-editing"
import { editKindOf } from "./cell-keys"
import { CellEditor, FieldInput } from "./CellEditor"
import { propertyLabel } from "./column-edits"
import { EditorPanel } from "./EditorPanel"
import { fieldCell, initialText } from "./field-cell"
import { liveOptions } from "./option-list"

interface BulkProps {
  /** The DOM id of the button the editor opens under. */
  anchorId: string
  property: Property
  /** At least one row. */
  rows: readonly DatabaseRow[]
  locale: string
  onEdit: (edit: BulkEdit) => void
  onClose: (how: EditorClose) => void
}

export function BulkEditor({ editing, ...props }: BulkProps & { editing: CellEditing }) {
  const { anchorId, property, rows, locale, onEdit, onClose } = props
  const commit = useRef<EditorCommit>({ current: null }).current
  const done = useRef(false)
  // A date is picked in steps, start then end. It is saved once when the picker closes.
  const date = useRef<{ cell: Extract<BulkEdit, { kind: "set" }>["cell"] } | null>(null)

  const shared = sharedCell(rows, property)
  // A placeholder row with the shared value. It is empty if the rows differ.
  const row: DatabaseRow = { ...rows[0], noteId: "", title: "", values: shared ? { [property.id]: rows[0].values[property.id] } : {} }

  let multi: NonNullable<CellEditing["bulk"]>["multi"]
  if (property.type === "multi") {
    const chosen: string[] = []
    const some = new Set<string>()
    for (const option of liveOptions(property)) {
      const holding = rows.filter((each) => {
        const cell = read(each, property)
        return cell?.kind === "multi" && cell.optionIds.includes(option.id)
      }).length
      if (holding === rows.length) chosen.push(option.id)
      else if (holding > 0) some.add(option.id)
    }
    multi = { chosen, some, toggle: (optionId, add) => onEdit({ kind: "multi", optionId, add }) }
  }

  const bulk: CellEditing = {
    ...editing,
    writes: {
      ...editing.writes,
      write: (_rowId, _propertyId, next) => {
        if (property.type === "date") date.current = { cell: next }
        else onEdit({ kind: "set", cell: next })
      },
    },
    bulk: { mixed: shared === undefined, multi },
  }

  const close = (how: EditorClose) => {
    // Clicking outside can also blur the editor and call this twice.
    if (done.current) return
    done.current = true
    if (how !== "escape") {
      commit.current?.()
      if (date.current) onEdit({ kind: "set", cell: date.current.cell })
    }
    onClose(how)
  }
  useLayoutEffect(() => saveOnLeave(() => close("outside-grid")))

  if (editKindOf(property) === "field") return <BulkField {...props} />
  return (
    <CellEditingContext value={bulk}>
      <CellEditor gridId={anchorId} cellDomId={anchorId} beside row={row} property={property} locale={locale} seed={null} commit={commit} onClose={close} />
    </CellEditingContext>
  )
}

/** For text, number, URL, email and phone. Nothing is saved unless the field changed. */
function BulkField({ anchorId, property, rows, locale, onEdit, onClose }: BulkProps) {
  const t = useT()
  const [opened] = useState(() => (sharedCell(rows, property) ? initialText(rows[0], property, locale) : ""))
  const [mixed] = useState(() => sharedCell(rows, property) === undefined)
  const [value, setValue] = useState(opened)
  const [invalid, setInvalid] = useState(false)
  const touched = useRef(false)
  const done = useRef(false)

  const finish = (how: EditorClose, edit: BulkEdit | null) => {
    done.current = true
    if (edit) onEdit(edit)
    onClose(how)
  }

  const close = (how: EditorClose) => {
    if (done.current) return
    if (how === "escape" || bulkAnswer(value, opened) === "skip") {
      finish(how, null)
      return
    }
    const next = fieldCell(property, value, locale)
    if (next !== undefined) {
      finish(how, { kind: "set", cell: next })
      return
    }
    // Enter and Tab keep the editor open to fix the text. A click outside closes it and shows a warning.
    if (how === "enter" || how === "tab" || how === "shift-tab") {
      setInvalid(true)
      return
    }
    toast.warning(t("NotesEditor", "DatabaseBulkMisfit"))
    finish(how, null)
  }
  useLayoutEffect(() => saveOnLeave(() => close("outside-grid")))

  return (
    <EditorPanel
      gridId={anchorId}
      cellDomId={anchorId}
      onClose={close}
      cover={false}
      keepPlace
      label={propertyLabel(property, t)}
      className="w-[280px] max-w-[calc(100vw-16px)] rounded-pop p-0 data-[state=open]:animate-none"
    >
      <FieldInput
        value={value}
        multiline={property.type === "text"}
        selectAll
        label={propertyLabel(property, t)}
        placeholder={mixed ? t("NotesEditor", "DatabaseBulkMixed") : undefined}
        invalid={invalid}
        onChange={(next) => {
          touched.current = true
          setInvalid(false)
          setValue(next)
        }}
        onKeyDown={(event) => {
          // A mixed field opens empty. Delete or Backspace in it clears every row.
          if (!mixed || touched.current || (event.key !== "Delete" && event.key !== "Backspace")) return
          event.preventDefault()
          finish("enter", { kind: "set", cell: null })
        }}
        onClose={close}
      />
      {invalid ? <div className="border-t border-line-soft px-2 py-1.5 text-[12.5px] text-danger-ink">{t("NotesEditor", "DatabaseBulkMisfit")}</div> : null}
    </EditorPanel>
  )
}
