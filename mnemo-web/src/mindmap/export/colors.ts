export interface ColorFlattener {
  readonly flatten: (css: string) => string
  readonly dispose: () => void
}

export function createColorFlattener(host: HTMLElement = document.body): ColorFlattener {
  const cache = new Map<string, string>()

  const probe = document.createElement("span")
  probe.setAttribute("aria-hidden", "true")
  probe.style.cssText = "position:absolute;left:-9999px;top:0;width:0;height:0;pointer-events:none"
  host.appendChild(probe)

  let paint: CanvasRenderingContext2D | null | undefined

  const flatten = (css: string): string => {
    const known = cache.get(css)
    if (known !== undefined) {
      return known
    }

    const flat = resolve(css) ?? css
    cache.set(css, flat)
    return flat
  }

  const resolve = (css: string): string | null => {
    probe.style.color = ""
    probe.style.color = css
    if (probe.style.color === "") {
      return null
    }

    const computed = getComputedStyle(probe).color
    if (!computed) {
      return null
    }
    return toLiteral(computed)
  }

  const toLiteral = (computed: string): string | null => {
    const ctx = context()
    if (!ctx) {
      return computed
    }

    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = "#000"
    ctx.fillStyle = computed
    ctx.fillRect(0, 0, 1, 1)

    let pixel: Uint8ClampedArray
    try {
      pixel = ctx.getImageData(0, 0, 1, 1).data
    } catch {
      return computed
    }

    const [r, g, b, a] = pixel
    if (a === 0) {
      return "none"
    }
    if (a === 255) {
      return `#${hex(r)}${hex(g)}${hex(b)}`
    }
    return `rgba(${r}, ${g}, ${b}, ${round(a / 255)})`
  }

  const context = (): CanvasRenderingContext2D | null => {
    if (paint === undefined) {
      const canvas = document.createElement("canvas")
      canvas.width = 1
      canvas.height = 1
      paint = canvas.getContext("2d", { willReadFrequently: true })
    }
    return paint
  }

  return {
    flatten,
    dispose: () => probe.remove(),
  }
}

function hex(value: number): string {
  return value.toString(16).padStart(2, "0")
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}
