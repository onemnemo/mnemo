import { fitSize, type Size } from "./geometry"

// Keeps a revealed card above the grade row.
export const BOX_HEIGHT_CAP = 446
// Below this the card column scrolls instead.
export const BOX_HEIGHT_FLOOR = 160
export const COMPACT_MAX_HEIGHT = 640
export const COMPACT_IMAGE_SHARE = 0.7

export interface BoxHeightInput {
  column: number
  chrome: number
  compact: boolean
}

export function boxHeight({ column, chrome, compact }: BoxHeightInput): number {
  const room = Math.floor(column - chrome)
  const capped = compact ? room : Math.min(room, BOX_HEIGHT_CAP)
  return Math.max(BOX_HEIGHT_FLOOR, capped)
}

// Assumed image shape until the real size has loaded.
export const PLACEHOLDER_IMAGE: Size = { w: 4, h: 3 }

export interface StageLayout {
  box: Size
  fitted: Size
}

export function stageLayout(args: { natural: Size | null; inner: number; height: number; compact: boolean }): StageLayout {
  const natural = args.natural ?? PLACEHOLDER_IMAGE
  const width = args.compact ? Math.floor(args.inner * COMPACT_IMAGE_SHARE) : args.inner
  const fitted = fitSize(natural, { w: width, h: args.height })
  return { fitted, box: args.compact ? fitted : { w: args.inner, h: args.height } }
}
