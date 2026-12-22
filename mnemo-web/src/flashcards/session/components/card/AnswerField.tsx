import { useLayoutEffect, useRef, type KeyboardEvent } from "react"

import type { CardDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { isComposingKey } from "@/lib/composing"
import { cn } from "@/lib/utils"

import type { TestInput } from "./useStudyCard"

const SUPPORTS_FIELD_SIZING = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content")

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
    // Enter confirms an IME candidate and must not reveal the answer.
    if (isComposingKey(event)) return
    event.preventDefault()
    onReveal()
  }

  return (
    <textarea
      // Keyed on the card so autoFocus fires for each new card.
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
