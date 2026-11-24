import { useEffect, useRef, useState } from "react"

import type { CardTypeFieldDto } from "@/api/types"
import { AppIcon } from "@/components/icon/AppIcon"
import { Tooltip } from "@/components/ui/tooltip"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { AttachmentStrip } from "../../editor/components/AttachmentStrip"
import { SHEET, SHEET_LABEL } from "../../editor/components/sheet-styles"
import { FormatBar } from "../../editor/components/FormatBar"
import type { DraftAttachment } from "../../editor/draft"
import {
  IMAGE_ACCEPT,
  MAX_ATTACHMENTS_PER_SIDE,
  wrapAround,
  wrapCloze,
  wrapWithMarker,
  type TextEdit,
} from "../../editor/editor-state"

/** The cards that wait on a field being filled, and the line that names them. */
export interface FieldWaiting {
  count: number
  tip: string
}

/** One field of a card type as a sheet. Attachments hang off the field, not off a card side. */
export function FieldEditor({
  field,
  value,
  isCloze,
  focusSignal,
  primary,
  waiting,
  optional,
  attachments,
  onChange,
  onAttachFiles,
  onRemoveAttachment,
}: {
  field: CardTypeFieldDto
  value: string
  /** Whether this field carries the deletions, which is what puts the cloze button on the bar. */
  isCloze: boolean
  /** Focus this field whenever the value changes; ignored when not supplied. */
  focusSignal?: number
  /** The first field of the type, which is written large and given more room. */
  primary: boolean
  /** Set while a card of the type is held back until this field has text. */
  waiting?: FieldWaiting
  /** No card needs this field, so the label says so while no card waits on it. */
  optional?: boolean
  attachments: DraftAttachment[]
  onChange: (next: string) => void
  onAttachFiles: (fieldId: string, files: File[]) => void
  onRemoveAttachment: (fieldId: string, key: string) => void
}) {
  const t = useT()
  const textarea = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [active, setActive] = useState(false)

  const canAttach = attachments.length < MAX_ATTACHMENTS_PER_SIDE

  useEffect(() => {
    if (focusSignal) textarea.current?.focus()
  }, [focusSignal])

  const applyEdit = (transform: (text: string, start: number, end: number) => TextEdit) => {
    const element = textarea.current
    if (!element) return
    const start = Math.min(element.selectionStart, element.selectionEnd)
    const end = Math.max(element.selectionStart, element.selectionEnd)
    const edit = transform(value, start, end)
    onChange(edit.text)
    // The caret has to be placed after React has written the new value, or it lands in the old
    // text and the browser moves it to the end.
    requestAnimationFrame(() => {
      element.focus()
      const caret = Math.max(0, Math.min(edit.caret, edit.text.length))
      element.setSelectionRange(caret, caret)
    })
  }

  const mark = (marker: string) => () => applyEdit((text, start, end) => wrapWithMarker(text, start, end, marker))

  const attach = (files: File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"))
    if (images.length > 0) onAttachFiles(field.id, images)
  }

  return (
    <div
      onDragOver={(event) => {
        if (!canAttach) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(event) => {
        event.preventDefault()
        setDragging(false)
        attach(Array.from(event.dataTransfer.files))
      }}
      onFocus={() => setActive(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive(false)
      }}
      className={cn(
        "group/f grid grid-cols-[minmax(0,1fr)_auto]",
        // The sheet you are about to drop into says so itself.
        dragging ? "rounded-[10px] bg-accent-wash shadow-[0_0_0_1.5px_var(--accent)]" : SHEET,
      )}
    >
      <div className="col-start-1 row-start-1 flex h-10 min-w-0 items-center gap-2 pl-3.5">
        <span className={SHEET_LABEL}>{field.name}</span>
        {waiting ? (
          <Tooltip label={waiting.tip}>
            <span className="truncate text-[12.5px] text-ink-4">
              {tPlural(t, "Flashcards", { one: "FactWaitingOne", many: "FactWaitingMany" }, waiting.count)}
            </span>
          </Tooltip>
        ) : optional ? (
          <span className="text-[12.5px] text-ink-4">{t("Flashcards", "FieldOptional")}</span>
        ) : null}
      </div>

      {/* Ahead of the text so Tab goes text to text and Shift+Tab reaches the marks. */}
      <div className="col-start-2 row-start-1 flex h-10 items-center gap-px pr-1.5">
        <FormatBar
          className="invisible opacity-0 transition-[opacity,visibility] duration-[var(--duration-fast)] group-focus-within/f:visible group-focus-within/f:opacity-100"
          isCloze={isCloze}
          onBold={mark("**")}
          onItalic={mark("*")}
          onUnderline={mark("__")}
          onCode={mark("`")}
          onHighlight={mark("==")}
          onFormula={mark("$")}
          onBullet={() => applyEdit((text, start, end) => wrapAround(text, start, end, "\n- ", ""))}
          onCloze={() => applyEdit(wrapCloze)}
        />
        <Tooltip label={t("Flashcards", "InsertImage")} detail={t("Flashcards", "FactAttachmentsHint")}>
          <button
            type="button"
            aria-label={t("Flashcards", "InsertImage")}
            disabled={!canAttach}
            tabIndex={active ? 0 : -1}
            onClick={() => picker.current?.click()}
            className="grid size-7 place-items-center rounded-md text-ink-4 transition-colors hover:bg-frame-hover hover:text-ink disabled:pointer-events-none disabled:opacity-35"
          >
            <AppIcon name="image-plus" size={15} />
          </button>
        </Tooltip>
      </div>

      <textarea
        ref={textarea}
        aria-label={field.name}
        placeholder={field.hint ?? undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (isCloze && event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c") {
            event.preventDefault()
            applyEdit(wrapCloze)
          }
        }}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files)
          // Only swallow the paste when it actually carried an image; a mixed clipboard should
          // still drop its text into the box.
          if (files.some((file) => file.type.startsWith("image/"))) event.preventDefault()
          attach(files)
        }}
        rows={primary ? 3 : 2}
        className={cn(
          "col-span-2 row-start-2 w-full resize-none bg-transparent px-3.5 pb-3.5 text-ink outline-none placeholder:text-ink-4",
          primary ? "text-[18px] font-medium leading-[1.45] tracking-[-0.006em]" : "text-[15.5px] leading-[1.55]",
        )}
      />

      {attachments.length > 0 ? (
        <div className="col-span-2 row-start-3 px-3.5 pb-3.5">
          <AttachmentStrip
            attachments={attachments}
            canAttach={canAttach}
            onAdd={() => picker.current?.click()}
            onRemove={(key) => onRemoveAttachment(field.id, key)}
          />
        </div>
      ) : null}

      <input
        ref={picker}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        className="hidden"
        onChange={(event) => {
          attach(Array.from(event.target.files ?? []))
          // Reset so picking the same file twice in a row still fires a change event.
          event.target.value = ""
        }}
        aria-label={t("Flashcards", "InsertImage")}
      />
    </div>
  )
}
