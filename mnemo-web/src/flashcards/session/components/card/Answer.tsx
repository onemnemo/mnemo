import { CardText } from "@/flashcards/CardText"
import type { PromptSize } from "@/flashcards/study"
import { cn } from "@/lib/utils"

export function Answer({ paragraphs, size, className }: { paragraphs: string[]; size: PromptSize; className?: string }) {
  return (
    <div data-selectable data-size={size} className={cn("chat-prose sc-answer whitespace-pre-wrap", className)}>
      {paragraphs.map((para, i) => (
        <CardText key={i}>{para}</CardText>
      ))}
    </div>
  )
}
