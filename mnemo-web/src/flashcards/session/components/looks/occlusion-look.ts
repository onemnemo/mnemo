/** How the slab dresses an occlusion card, which keeps its own geometry and takes only the surface. */
export const OCCLUSION_DRESS = {
  outer: "rounded-2xl bg-canvas-sunken dark:bg-ink/[0.01] dark:shadow-[0_0_0_1px_var(--line)]",
  /** Padding of the question and image part, and of the answer part. */
  upper: "px-12 pt-10",
  lower: "px-12 pb-11",
  answerPanel:
    "mt-7 rounded-xl bg-surface-float px-[26px] py-[22px] dark:mt-8 dark:rounded-none dark:border-t dark:border-line dark:bg-transparent dark:px-0 dark:pt-7 dark:pb-0",
}
