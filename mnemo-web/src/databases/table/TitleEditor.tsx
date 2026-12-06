/** The input that replaces a title cell while it is edited. The grid reads Return and Escape off it. */

import { useLayoutEffect, useRef } from "react"

import { useT } from "@/i18n/useT"

export function TitleEditor({
  initial,
  seeded,
  caret = null,
  onChange,
  onBlur,
}: {
  initial: string
  /** The text came from a typed character, so the caret goes after it instead of selecting all. */
  seeded: boolean
  /** Where a click on the title put the caret; null selects the whole title. */
  caret?: number | null
  onChange: (value: string) => void
  onBlur: () => void
}) {
  const t = useT()
  const input = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.focus()
    if (seeded) el.setSelectionRange(el.value.length, el.value.length)
    else if (caret !== null) el.setSelectionRange(Math.min(caret, el.value.length), Math.min(caret, el.value.length))
    else el.select()
    // Only the first mount decides where the caret goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <input
      ref={input}
      defaultValue={initial}
      aria-label={t("NotesEditor", "DatabaseRowTitle")}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none"
    />
  )
}
