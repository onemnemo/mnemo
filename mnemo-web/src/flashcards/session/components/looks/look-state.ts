import { useEffect, useMemo, useRef, type CSSProperties, type MouseEvent, type RefObject } from "react"

import type { CardDto } from "@/api/types"
import { useSettingValue } from "@/settings/store"

import { answerText, promptSize, promptText, type PromptSize } from "../../../study"
import { useElementSize } from "../../../occlusion/hooks"
import { forSide } from "../attachment-side"
import { isCardActionClick } from "../card-click"

/** The typed answer a Test card carries. Review cards have none. */
export interface TestInput {
  answer: string
  onAnswerChange: (text: string) => void
}

export interface LookCardProps {
  card: CardDto
  revealed: boolean
  canUndo: boolean
  onReveal: () => void
  onEdit: () => void
  onFlag: () => void
  onUndo: () => void
  test?: TestInput
}

/** Below this the column is a panel and each look makes room. */
export const NARROW_WIDTH = 600

/** The look root's scale factor: the Markdown font size over the 16px every look is written at. */
export function useCardScale(): CSSProperties {
  const size = useSettingValue("Markdown.FontSize", "16px")
  const px = parseFloat(size)
  return { "--card-k": Number.isFinite(px) && px > 0 ? px / 16 : 1 } as CSSProperties
}

export function useNarrow(ref: RefObject<HTMLElement | null>): boolean {
  const width = useElementSize(ref).w
  return width > 0 && width < NARROW_WIDTH
}

export interface CardParts {
  size: PromptSize
  /** What the prompt line says now: for a cloze card in review, the filled sentence once revealed. */
  prompt: string
  filled: boolean
  /** The answer text, split into paragraphs. For a filled cloze card this is only the extra. */
  answer: string[]
  frontImage: boolean
  backImage: boolean
}

export function useCardParts(card: CardDto, revealed: boolean, test: boolean): CardParts {
  return useMemo(() => {
    const frontImage = forSide(card.attachments, "front").length > 0
    const backImage = forSide(card.attachments, "back").length > 0
    const masked = promptText(card)
    const size = promptSize(masked, frontImage)
    const paragraphs = answerText(card)
      .split(/\n{2,}/)
      .filter((p) => p.trim() !== "")
    const fills = card.type === "cloze" && !test
    const filled = fills && revealed && paragraphs.length > 0
    return {
      size,
      prompt: filled ? paragraphs[0] : masked,
      filled,
      answer: fills ? paragraphs.slice(1) : paragraphs,
      frontImage,
      backImage,
    }
  }, [card, revealed, test])
}

const STEP_DOWN: Record<PromptSize, PromptSize> = { s: "m", m: "l", l: "l" }

export function stepDown(size: PromptSize): PromptSize {
  return STEP_DOWN[size]
}

export function prefersReducedMotion(): boolean {
  const mode = document.documentElement.getAttribute("data-motion")
  if (mode === "reduced") return true
  if (mode === "full") return false
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

/** Brings a revealed answer into view when it lands below the visible part of the column. */
export function useRevealScroll(ref: RefObject<HTMLElement | null>, revealed: boolean): void {
  useEffect(() => {
    const element = ref.current
    if (!revealed || !element || typeof element.scrollIntoView !== "function") return
    element.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" })
  }, [ref, revealed])
}

/** The state every look needs: its scale, its parts, whether the column is a panel, and the click that reveals. */
export function useLook(props: LookCardProps) {
  const { card, revealed, test, onReveal } = props
  const root = useRef<HTMLDivElement | null>(null)
  const answerRef = useRef<HTMLDivElement | null>(null)
  const narrow = useNarrow(root)
  const scale = useCardScale()
  const parts = useCardParts(card, revealed, test !== undefined)
  useRevealScroll(answerRef, revealed)

  // A test card never reveals on click: the box has the focus and a stray click would give the answer away.
  const reveal = (event: MouseEvent<HTMLElement>) => {
    if (test || isCardActionClick(event)) return
    if (window.getSelection()?.toString()) return
    onReveal()
  }

  return { root, answerRef, narrow, scale, parts, reveal }
}

