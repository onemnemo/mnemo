import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

const BUTTON_CLASS =
  "grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-hover hover:text-ink"

/**
 * The formatting marks that sit in a field's label row while it has focus, so a card at rest
 * shows no chrome at all.
 *
 * Mousedown is prevented on the whole bar: clicking a button would otherwise blur the textarea,
 * and every transform needs the selection that focus is holding.
 */
export function FormatBar({
  isCloze,
  className,
  onBold,
  onItalic,
  onUnderline,
  onCode,
  onHighlight,
  onFormula,
  onBullet,
  onCloze,
}: {
  isCloze: boolean
  className?: string
  onBold: () => void
  onItalic: () => void
  onUnderline: () => void
  onCode: () => void
  onHighlight: () => void
  onFormula: () => void
  onBullet: () => void
  onCloze: () => void
}) {
  const t = useT()
  const fc = (key: string) => t("Flashcards", key)

  const marks = [
    { icon: "bold", label: fc("CardEditorBold"), onClick: onBold },
    { icon: "italic", label: fc("CardEditorItalic"), onClick: onItalic },
    { icon: "underline", label: fc("CardEditorUnderline"), onClick: onUnderline },
    { icon: "code", label: fc("CardEditorCode"), onClick: onCode },
    { icon: "highlighter", label: fc("CardEditorHighlight"), onClick: onHighlight },
    { icon: "sigma", label: fc("CardEditorFormula"), onClick: onFormula },
    { icon: "list", label: fc("CardEditorBullet"), onClick: onBullet },
  ]

  return (
    <div className={cn("flex items-center gap-px", className)} onMouseDown={(event) => event.preventDefault()}>
      {marks.map((mark) => (
        <button key={mark.icon} type="button" title={mark.label} aria-label={mark.label} onClick={mark.onClick} className={BUTTON_CLASS}>
          <AppIcon name={mark.icon} size={15} />
        </button>
      ))}

      {isCloze ? (
        <>
          <span className="mx-1 h-4 w-px bg-line" />
          <button
            type="button"
            title={fc("CardEditorClozeWrap")}
            aria-label={fc("CardEditorClozeWrap")}
            onClick={onCloze}
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-tone-blue transition-colors hover:bg-tone-blue-wash"
          >
            <AppIcon name="braces" size={15} />
            {fc("TypeCloze")}
          </button>
        </>
      ) : null}
    </div>
  )
}
