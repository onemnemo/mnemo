import type { CardLook } from "../../card-look"

/** How the active look dresses an occlusion card, which keeps its own geometry and takes only the surface. */
export interface OcclusionDress {
  outer: string
  /** Padding of the question and image part, and of the answer part. */
  upper: string
  lower: string
  /** The image's own frame, for the look with no surface. */
  stage: string
  /** Set when the answer sits in its own panel. */
  answerPanel: string
}

const DRESS: Record<CardLook, OcclusionDress> = {
  page: {
    outer: "",
    upper: "",
    lower: "pt-8",
    stage: "overflow-hidden rounded-lg shadow-[0_0_0_1px_var(--line)]",
    answerPanel: "",
  },
  slab: {
    outer: "rounded-2xl bg-canvas-sunken dark:bg-ink/[0.01] dark:shadow-[0_0_0_1px_var(--line)]",
    upper: "px-12 pt-10",
    lower: "px-12 pb-11",
    stage: "",
    answerPanel:
      "mt-7 rounded-xl bg-surface-float px-[26px] py-[22px] dark:mt-8 dark:rounded-none dark:border-t dark:border-line dark:bg-transparent dark:px-0 dark:pt-7 dark:pb-0",
  },
}

export function occlusionDress(look: CardLook): OcclusionDress {
  return DRESS[look]
}
