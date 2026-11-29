export interface ImageCrop {
  x: number
  y: number
  w: number
  h: number
  /** Kept so a consumer can reserve the box before the file has decoded. */
  aspect: number
}

export interface Frame {
  fw: number
  fh: number
  /** The source's natural width over its natural height. */
  ratio: number
}

export interface View {
  /** 1 is cover fit. */
  zoom: number
  /** Fractions of the overhang, 0.5 being centred. */
  ox: number
  oy: number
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

export const FIT: View = { zoom: 1, ox: 0.5, oy: 0.5 }

/** Past this a better source is needed. */
export const ZOOM_MAX = 4

/** Keeps a degenerate crop from dividing by zero. */
export const MIN_FRACTION = 1e-6

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

// Kept here so the drag and the crop use the same numbers.
export function scaled({ fw, fh, ratio }: Frame, zoom: number): { sw: number; sh: number } {
  const frameAspect = fw / fh
  const base = ratio > frameAspect ? { w: fh * ratio, h: fh } : { w: fw, h: fw / ratio }
  return { sw: base.w * zoom, sh: base.h * zoom }
}

// An axis with no overhang is pinned to centre.
export function panBy(view: View, dx: number, dy: number, frame: Frame): View {
  const { sw, sh } = scaled(frame, view.zoom)
  const overhangX = sw - frame.fw
  const overhangY = sh - frame.fh
  return {
    ...view,
    ox: overhangX > 0.5 ? clamp(view.ox - dx / overhangX, 0, 1) : 0.5,
    oy: overhangY > 0.5 ? clamp(view.oy - dy / overhangY, 0, 1) : 0.5,
  }
}

// cx and cy are frame pixels from the top left. The slider and keyboard pass the frame centre so they share this path with the wheel.
export function zoomAt(view: View, next: number, cx: number, cy: number, frame: Frame): View {
  const before = scaled(frame, view.zoom)
  const ux = (view.ox * (before.sw - frame.fw) + cx) / before.sw
  const uy = (view.oy * (before.sh - frame.fh) + cy) / before.sh

  const zoom = clamp(next, 1, ZOOM_MAX)
  const after = scaled(frame, zoom)
  const overhangX = after.sw - frame.fw
  const overhangY = after.sh - frame.fh

  return {
    zoom,
    ox: overhangX > 0.5 ? clamp((ux * after.sw - cx) / overhangX, 0, 1) : 0.5,
    oy: overhangY > 0.5 ? clamp((uy * after.sh - cy) / overhangY, 0, 1) : 0.5,
  }
}

export function toCrop(view: View, frame: Frame): ImageCrop {
  const { sw, sh } = scaled(frame, view.zoom)
  const w = clamp(frame.fw / sw, 0, 1)
  const h = clamp(frame.fh / sh, 0, 1)
  return {
    x: view.ox * (1 - w),
    y: view.oy * (1 - h),
    w,
    h,
    aspect: frame.fw / frame.fh,
  }
}

// No frame is needed. A stored crop restores the view before anything is measured.
export function fromCrop(crop: ImageCrop): View {
  return {
    zoom: clamp(1 / Math.max(crop.w, crop.h), 1, ZOOM_MAX),
    ox: crop.w < 1 ? clamp(crop.x / (1 - crop.w), 0, 1) : 0.5,
    oy: crop.h < 1 ? clamp(crop.y / (1 - crop.h), 0, 1) : 0.5,
  }
}

export function wholeCrop(ratio: number): ImageCrop {
  return { x: 0, y: 0, w: 1, h: 1, aspect: ratio }
}

// Exact equality is safe because toCrop of FIT yields exactly 1 when the shapes match.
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
