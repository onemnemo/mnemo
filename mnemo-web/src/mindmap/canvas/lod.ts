export const CHROME_ZOOM_THRESHOLD = 0.4
export const LABEL_ZOOM_THRESHOLD = 0.15

export type LodBand = "full" | "labels" | "bare"

export function bandForZoom(zoom: number): LodBand {
  if (zoom >= CHROME_ZOOM_THRESHOLD) return "full"
  if (zoom >= LABEL_ZOOM_THRESHOLD) return "labels"
  return "bare"
}

// In the bare band each element must stay one box or the frame rate roughly halves.
export class LodController {
  private band: LodBand | null = null
  private readonly host: HTMLElement

  constructor(host: HTMLElement) {
    this.host = host
  }

  apply(zoom: number): boolean {
    const next = bandForZoom(zoom)
    if (next === this.band) {
      return false
    }
    this.band = next
    this.host.dataset.lod = next
    return true
  }

  current(): LodBand | null {
    return this.band
  }
}
