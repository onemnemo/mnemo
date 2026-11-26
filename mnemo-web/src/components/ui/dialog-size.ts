/**
 * The four dialog sizes. sm for a confirmation or a small picker, md for a short form, lg for an
 * editor, xl for a manager with a list beside its detail. xl also has a fixed height, so moving
 * between pages or items never resizes the frame.
 */
export type DialogSize = "sm" | "md" | "lg" | "xl"

export const DIALOG_WIDTH: Record<DialogSize, number> = { sm: 440, md: 560, lg: 720, xl: 1020 }

const DIALOG_XL_HEIGHT = 660

export const DIALOG_XL_STYLE = {
  width: `min(${DIALOG_WIDTH.xl}px, calc(100vw - 32px))`,
  height: DIALOG_XL_HEIGHT,
  maxHeight: "calc(100vh - 48px)",
} as const

/** The same widths as classes, for dialogs drawn with Radix directly. Each stops short of the window edge. */
export const DIALOG_WIDTH_CLASS: Record<DialogSize, string> = {
  sm: "w-[440px] max-w-[calc(100vw-3rem)]",
  md: "w-[560px] max-w-[calc(100vw-3rem)]",
  lg: "w-[720px] max-w-[calc(100vw-3rem)]",
  xl: "w-[1020px] max-w-[calc(100vw-2rem)]",
}

/** The xl frame's height as a class, capped by the window. */
export const DIALOG_XL_HEIGHT_CLASS = "h-[min(660px,calc(100vh-48px))]"
