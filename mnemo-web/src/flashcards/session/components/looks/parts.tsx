import { memo, useLayoutEffect, useRef, type KeyboardEvent } from "react"

import type { CardDto } from "@/api/types"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { CardText } from "../../../CardText"
import type { PromptSize } from "../../../study"
import { AttachmentCarousel, type ImageFrame } from "../AttachmentCarousel"
import type { TestInput } from "./look-state"
import "./card-looks.css"

export const Prompt = memo(function Prompt({
  text,
  size,
  filled,
  className,
  endPad,
}: {
  text: string
  size: PromptSize
  filled: boolean
  className?: string
  /** Room kept free on the right, in px, so a long first line stays clear of the corner actions. */
  endPad?: number
}) {
  return (
    <div
      style={endPad ? { paddingRight: endPad } : undefined}
      data-selectable
      data-size={size}
      data-cloze={filled ? "" : undefined}
      className={cn("sc-prompt whitespace-pre-wrap", className)}
    >
      <div key={filled ? "filled" : "masked"} className={filled ? "sc-fade" : undefined}>
        <CardText blanks>{text}</CardText>
      </div>
    </div>
  )
})

export function Answer({ paragraphs, size, className }: { paragraphs: string[]; size: PromptSize; className?: string }) {
  return (
    <div data-selectable data-size={size} className={cn("chat-prose sc-answer whitespace-pre-wrap", className)}>
      {paragraphs.map((para, i) => (
        <CardText key={i}>{para}</CardText>
      ))}
    </div>
  )
}

export function Label({ children, className }: { children: string; className?: string }) {
  return <div className={cn("sc-label", className)}>{children}</div>
}

export function CardImages({
  card,
  side,
  frame,
}: {
  card: CardDto
  side: "front" | "back"
  frame: ImageFrame
}) {
  return <AttachmentCarousel key={`${card.id}-${side}`} attachments={card.attachments} side={side} frame={frame} />
}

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

/** The text a Test card shows in place of the box once revealed. */
export function YourAnswer({ text, blank, className }: { text: string; blank: string; className?: string }) {
  return text.trim() ? (
    <div className={cn("sc-yours", className)}>{text}</div>
  ) : (
    <div className={cn("sc-yours opacity-70", className)}>{blank}</div>
  )
}
