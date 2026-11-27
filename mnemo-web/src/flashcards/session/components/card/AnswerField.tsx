import { useLayoutEffect, useRef, type KeyboardEvent } from "react"

import type { CardDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { TestInput } from "./useStudyCard"

const SUPPORTS_FIELD_SIZING = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")

/** The answer box: grows with its text, Enter reveals and Shift+Enter breaks the line. */
export function AnswerField({
  card,
  test,
  placeholder,
  minRows = 1,
  onReveal,
  className,
  onFocusChange,
}: {
  card: CardDto
  test: TestInput
  placeholder: string
  minRows?: number
  onReveal: () => void
  className?: string
  onFocusChange?: (focused: boolean) => void
}) {
  const t = useT()
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || SUPPORTS_FIELD_SIZING) return
    const fit = () => {
      el.style.height = "auto"
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    if (typeof ResizeObserver === "undefined") return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [test.answer])

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey) return
    // Enter confirms a candidate while composing, as in Japanese, and must not reveal.
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    event.preventDefault()
    onReveal()
  }

  return (
    <textarea
      // Keyed on the card so each one starts with the box focused.
      key={card.id}
      ref={ref}
      autoFocus
      rows={minRows}
      value={test.answer}
      onChange={(event) => test.onAnswerChange(event.target.value)}
      onKeyDown={onKeyDown}
      onFocus={() => onFocusChange?.(true)}
      onBlur={() => onFocusChange?.(false)}
      placeholder={placeholder}
      aria-label={t("Flashcards", "TestYourAnswerLabel")}
      className={cn("sc-field", className)}
      style={{ minHeight: `calc(${minRows} * 1lh)` }}
    />
  )
}
