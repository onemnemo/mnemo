export type DialogSize = "sm" | "md" | "lg" | "xl"

export const DIALOG_WIDTH: Record<DialogSize, number> = { sm: 440, md: 560, lg: 720, xl: 1020 }

const DIALOG_XL_HEIGHT = 660

export const DIALOG_XL_STYLE = {
  width: `min(${DIALOG_WIDTH.xl}px, calc(100vw - 32px))`,
  height: DIALOG_XL_HEIGHT,
  maxHeight: "calc(100vh - 48px)",
} as const

export const DIALOG_WIDTH_CLASS: Record<DialogSize, string> = {
  sm: "w-[440px] max-w-[calc(100vw-3rem)]",
  md: "w-[560px] max-w-[calc(100vw-3rem)]",
  lg: "w-[720px] max-w-[calc(100vw-3rem)]",
  xl: "w-[1020px] max-w-[calc(100vw-2rem)]",
}

export const DIALOG_XL_HEIGHT_CLASS = "h-[min(660px,calc(100vh-48px))]"
