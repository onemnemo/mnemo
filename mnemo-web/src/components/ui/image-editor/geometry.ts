export interface ImageCrop {
  x: number
  y: number
  w: number
  h: number
  /** Kept so a consumer can reserve the box before the file has decoded. */
  aspect: number
}

export interface Size {
  width: number
  height: number
}

/** In container pixels. */
export interface CropLayout {
  width: number
  height: number
  left: number
  top: number
}

/** Keeps a degenerate crop from dividing by zero. */
export const MIN_FRACTION = 1e-6

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

export function wholeCrop(ratio: number): ImageCrop {
  return { x: 0, y: 0, w: 1, h: 1, aspect: ratio }
}

// Exact equality is safe because a free frame over the whole picture is exactly 1 on both axes.
export function isWholeCrop(crop: ImageCrop): boolean {
  return crop.w === 1 && crop.h === 1
}

// Its shape comes from the natural size since crop.aspect would stretch the picture when they disagree.
export function fitCropToContainer(crop: ImageCrop, container: Size, natural: Size): CropLayout {
  const cw = Math.max(0, container.width)
  const ch = Math.max(0, container.height)
  if (cw === 0 || ch === 0) return { width: 0, height: 0, left: 0, top: 0 }

  const w = clamp(crop.w, MIN_FRACTION, 1)
  const h = clamp(crop.h, MIN_FRACTION, 1)

  let windowAspect = crop.aspect
  if (natural.width > 0 && natural.height > 0) windowAspect = (w * natural.width) / (h * natural.height)
  if (!(windowAspect > 0)) windowAspect = cw / ch

  const wider = windowAspect > cw / ch
  const windowW = wider ? ch * windowAspect : cw
  const windowH = wider ? ch : cw / windowAspect

  const width = windowW / w
  const height = windowH / h
  return {
    width,
    height,
    left: (cw - windowW) / 2 - crop.x * width,
    top: (ch - windowH) / 2 - crop.y * height,
  }
}
