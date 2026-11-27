import { memo } from "react"

import { CardText } from "@/flashcards/CardText"
import type { PromptSize } from "@/flashcards/study"
import { cn } from "@/lib/utils"

import "./card.css"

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
