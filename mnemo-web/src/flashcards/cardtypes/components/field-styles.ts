import { SHEET } from "../../editor/components/sheet-styles"

/** A text input of the card types dialog: a filled sheet that lifts and takes a soft ring on focus. */
export const FIELD = `h-8 min-w-0 px-2.5 text-[13px] text-ink outline-none placeholder:text-ink-3 ${SHEET} focus-within:bg-surface-float`

/** The same sheet for the template boxes. */
export const AREA = `w-full resize-none px-2.5 py-2 font-mono text-[12.5px] leading-[1.5] text-ink outline-none ${SHEET}`

/** The Only when menu, on the same fill instead of an outline. */
export const PICK =
  "bg-frame shadow-none hover:shadow-none data-[state=open]:bg-surface-float data-[state=open]:shadow-none focus-visible:shadow-none"
