export const MOTION_IDLE = 200

// Chromium fixes a promoted layer's raster scale. The hint is dropped once the map is still.
export class MotionHint {
  private moving = false
  private timer = 0
  private readonly host: HTMLElement
  private readonly idle: number

  constructor(host: HTMLElement, idle = MOTION_IDLE) {
    this.host = host
    this.idle = idle
  }

  moved(): void {
    if (!this.moving) {
      this.moving = true
      this.host.dataset.mmMotion = ""
    }
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.settle(), this.idle)
  }

  active(): boolean {
    return this.moving
  }

  dispose(): void {
    window.clearTimeout(this.timer)
    this.timer = 0
    this.settle()
  }

  private settle(): void {
    if (!this.moving) return
    this.moving = false
    delete this.host.dataset.mmMotion
  }
}
