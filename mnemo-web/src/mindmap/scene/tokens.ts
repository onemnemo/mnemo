// Documents store token names instead of colours. A map then looks right in either theme.

export const BRANCH_COUNT = 8

const TOKEN_VARS: Record<string, string> = {
  accent: "--accent",
  onAccent: "--accent-fg",
  solid: "--solid",
  onSolid: "--solid-fg",
  surface: "--canvas",
  surfaceAlt: "--canvas-sunken",
  textPrimary: "--ink",
  textMuted: "--ink-2",
  stroke: "--line",
}

const PALETTE_TOKEN = /^palette\.([1-8])$/

/** Colour literals pass through because a hand-written template may contain one. */
const LITERAL_PREFIX = /^(#|rgb|hsl|oklch|oklab|lab|lch|color-mix|var\()/

/** The double modulo keeps a negative index in range. */
export function branchSlot(index: number): number {
  return (((index % BRANCH_COUNT) + BRANCH_COUNT) % BRANCH_COUNT) + 1
}

export function branchToken(index: number): string {
  return `palette.${branchSlot(index)}`
}

export function branchColor(index: number): string {
  return `var(--branch-${branchSlot(index)})`
}

// The theme defines each wash so this file does not derive one.
export function branchWash(index: number): string {
  return `var(--branch-${branchSlot(index)}-wash)`
}

const PALETTE_VAR = /^var\(--branch-([1-8])\)$/

export function paletteSlotOf(color: string | null | undefined): number | null {
  const found = color ? PALETTE_VAR.exec(color) : null
  return found ? Number(found[1]) : null
}

export function washOf(color: string | null | undefined): string | null {
  const slot = paletteSlotOf(color)
  return slot === null ? null : `var(--branch-${slot}-wash)`
}

// Uses color-mix because an alpha suffix does not work on a var().
export function mixColor(color: string, percent: number): string {
  return `color-mix(in oklab, ${color} ${percent}%, transparent)`
}

/** The label colour that stands out most on a fill. The branch colours and the solid inks swap with the theme together. */
export function inkOn(fill: string): string {
  if (fill === "accent") {
    return "onAccent"
  }
  if (fill === "solid" || paletteSlotOf(cssColor(fill)) !== null) {
    return "onSolid"
  }
  const luminance = luminanceOfHex(fill)
  if (luminance === null) {
    return "textPrimary"
  }
  // Black and white contrast equally at this luminance.
  return luminance > 0.179 ? "var(--paper-ink)" : "var(--paper-fg)"
}

function luminanceOfHex(color: string): number | null {
  const found = /^#(?:([0-9a-f]{3})|([0-9a-f]{6}))$/i.exec(color)
  if (!found) {
    return null
  }
  const digits = found[2] ?? [...found[1]].map((digit) => digit + digit).join("")
  const [red, green, blue] = [0, 2, 4].map((at) => {
    const channel = Number.parseInt(digits.slice(at, at + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

// An invalid value would drop the whole style attribute.
export function cssColor(token: string | null | undefined): string | undefined {
  if (!token) {
    return undefined
  }

  const variable = TOKEN_VARS[token]
  if (variable) {
    return `var(${variable})`
  }

  const palette = PALETTE_TOKEN.exec(token)
  if (palette) {
    return `var(--branch-${palette[1]})`
  }

  return LITERAL_PREFIX.test(token) ? token : undefined
}
