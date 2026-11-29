// Real measurement matters because a character count is off enough to make a packed tree overlap.

import type { InlineSpan } from "@/notes/model/types"

import type { FontScale, NodeShape } from "../model/document"
import { flattenRuns, runsKey } from "../model/runs"
import type { ContentBody } from "./content"
import { RICH_BOX_CLASS, richBoxStyle } from "./rich-box"

export interface Font {
  readonly size: number
  readonly weight: number
  readonly maxWidth: number
  readonly letterSpacing: string
}

export const FONTS: Record<FontScale, Font> = {
  xl: { size: 20, weight: 600, maxWidth: 260, letterSpacing: "-0.016em" },
  l: { size: 16.5, weight: 600, maxWidth: 230, letterSpacing: "-0.014em" },
  m: { size: 14, weight: 500, maxWidth: 190, letterSpacing: "-0.005em" },
  s: { size: 12.5, weight: 450, maxWidth: 165, letterSpacing: "-0.005em" },
}

// The scene stores the font size. The scale is found by matching it here.
export function fontScaleOf(size: number): FontScale {
  for (const scale of Object.keys(FONTS) as FontScale[]) {
    if (FONTS[scale].size === size) {
      return scale
    }
  }
  return "m"
}

const LINE_RATIO = 1.35

const PAD: Record<NodeShape, { x: number; y: number }> = {
  plain: { x: 3, y: 2 },
  pill: { x: 10, y: 5 },
  card: { x: 11, y: 7 },
  outline: { x: 11, y: 7 },
}

const ROOT_PAD = { x: 16, y: 10 }

const EMPTY_WIDTH = 68
const MIN_WIDTH = 26

const TASK_EXTRA = 21

const COLLAPSED_EXTRA = 24

const REF_EXTRA = 20

export const BADGE_SIZE = 9.5
const BADGE_GAP = 10

// Past eight lines a node reads as a file rather than an outline point.
const CODE_PAD = { x: 8, y: 8 }
const CODE_LINES = 8

export type TextMeasurer = (text: string, size: number, weight: number, letterSpacing?: string) => number

// Only a rendering can size bold words, superscripts and equations.
export type RichMeasurer = (runs: readonly InlineSpan[], font: Font) => { width: number; height: number }

export type RunRenderer = (host: HTMLElement, runs: readonly InlineSpan[]) => void

export function lineHeightOf(font: Font): number {
  return Math.round(font.size * LINE_RATIO)
}

// The app's two faces are spelled as the stylesheet spells them. Measuring in another face gives the wrong box.
export const FONT_FAMILY = '"Inter", "Segoe UI", Arial, sans-serif'
export const MONO_FAMILY = '"Geist Mono", ui-monospace, "Cascadia Mono", monospace'

export const estimateWidth: TextMeasurer = (text, size) => text.length * size * 0.54

// Memoized because a map re-measures the same strings on every layout.
export function canvasMeasurer(family: string = FONT_FAMILY): TextMeasurer {
  let context: CanvasRenderingContext2D | null = null
  try {
    context = document.createElement("canvas").getContext("2d")
  } catch {
    context = null
  }
  if (!context) {
    return estimateWidth
  }

  const ctx = context
  const cache = new Map<string, number>()
  return (text, size, weight, letterSpacing) => {
    const key = `${weight}|${size}|${letterSpacing ?? ""}|${text}`
    const hit = cache.get(key)
    if (hit !== undefined) {
      return hit
    }
    // Cleared whole because a map's labels change all at once.
    if (cache.size > 4000) {
      cache.clear()
    }
    ctx.font = `${weight} ${size}px ${family}`
    // Measured with the label's tracking because an untracked width runs wide.
    // Older engines lack letterSpacing and keep the untracked width.
    if ("letterSpacing" in ctx) {
      ctx.letterSpacing = letterSpacing ?? "0px"
    }
    const width = ctx.measureText(text).width
    cache.set(key, width)
    return width
  }
}

// It has the canvas label's class and style so the box read here is the box drawn.
let richHost: HTMLElement | null = null

function richHostFor(font: Font): HTMLElement {
  if (!richHost) {
    richHost = document.createElement("span")
    richHost.className = RICH_BOX_CLASS
    richHost.setAttribute("aria-hidden", "true")
    richHost.style.cssText = "position:absolute;left:-99999px;top:0;visibility:hidden"
    document.body.appendChild(richHost)
  }
  Object.assign(richHost.style, richBoxStyle({ font, lineHeight: lineHeightOf(font) }))
  return richHost
}

// Rounded up because a rounded-down width can wrap differently.
export function richMeasurer(render: RunRenderer): RichMeasurer {
  const cache = new Map<string, { width: number; height: number }>()

  return (runs, font) => {
    const key = `${font.size}|${font.weight}|${font.letterSpacing}|${runsKey(runs)}`
    const hit = cache.get(key)
    if (hit !== undefined) {
      return hit
    }

    try {
      const host = richHostFor(font)
      render(host, runs)
      const rect = host.getBoundingClientRect()
      const box = { width: Math.ceil(rect.width), height: Math.ceil(rect.height) }
      if (cache.size > 2000) {
        cache.clear()
      }
      cache.set(key, box)
      return box
    } catch {
      return estimateRuns(estimateWidth)(runs, font)
    }
  }
}

export function estimateRuns(measure: TextMeasurer): RichMeasurer {
  return (runs, font) => {
    const wrapped = wrapText(flattenRuns(runs), font, measure)
    return { width: Math.ceil(wrapped.width), height: wrapped.lines.length * lineHeightOf(font) }
  }
}

export interface Measurers {
  readonly text: TextMeasurer
  readonly mono: TextMeasurer
  readonly rich: RichMeasurer
}

// The thumbnail uses estimates because a DOM layout per node would make scrolling stutter.
export function measurersFrom(measure: TextMeasurer): Measurers {
  return { text: measure, mono: measure, rich: estimateRuns(measure) }
}

export function domMeasurers(render: RunRenderer): Measurers {
  return { text: canvasMeasurer(), mono: canvasMeasurer(MONO_FAMILY), rich: richMeasurer(render) }
}

export interface WrappedText {
  readonly lines: readonly string[]
  readonly width: number
}

export function wrapText(text: string, font: Font, measure: TextMeasurer): WrappedText {
  if (text.trim() === "") {
    return { lines: [""], width: 0 }
  }

  const lines: string[] = []
  let width = 0
  for (const paragraph of text.split(/\r?\n/)) {
    const wrapped = wrapParagraph(paragraph, font, measure)
    lines.push(...wrapped.lines)
    width = Math.max(width, wrapped.width)
  }
  return { lines, width }
}

function wrapParagraph(text: string, font: Font, measure: TextMeasurer): WrappedText {
  const words = text.split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return { lines: [""], width: 0 }
  }

  const lines: string[] = []
  let line = ""
  let width = 0

  const push = (value: string) => {
    lines.push(value)
    width = Math.max(width, measure(value, font.size, font.weight, font.letterSpacing))
  }

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (measure(candidate, font.size, font.weight, font.letterSpacing) <= font.maxWidth) {
      line = candidate
      continue
    }

    if (line) {
      push(line)
      line = ""
    }

    if (measure(word, font.size, font.weight, font.letterSpacing) <= font.maxWidth) {
      line = word
      continue
    }

    let chunk = ""
    for (const char of word) {
      if (chunk && measure(chunk + char, font.size, font.weight, font.letterSpacing) > font.maxWidth) {
        push(chunk)
        chunk = char
      } else {
        chunk += char
      }
    }
    line = chunk
  }

  if (line) {
    push(line)
  }

  return { lines, width }
}

export interface MeasureRequest {
  readonly text: string
  readonly shape: NodeShape
  readonly fontScale: FontScale
  readonly isRoot: boolean
  readonly isTask?: boolean
  readonly isCollapsed?: boolean
  readonly isRef?: boolean
  readonly badge?: string
  readonly body?: ContentBody
  readonly runs?: readonly InlineSpan[]
}

export interface MeasuredNode {
  readonly width: number
  readonly height: number
  readonly lines: readonly string[]
  readonly font: Font
  readonly lineHeight: number
  readonly padding: { readonly x: number; readonly y: number }
}

export function measureNode(request: MeasureRequest, measurers: Measurers): MeasuredNode {
  const font = FONTS[request.fontScale] ?? FONTS.m

  if (request.body === "code") {
    return measureCode(request.text, font, measurers.mono)
  }

  const padding = request.isRoot ? ROOT_PAD : (PAD[request.shape] ?? PAD.card)
  const lineHeight = lineHeightOf(font)

  // Rich bodies keep their lines too. Export and the thumbnail and find all read them.
  const wrapped = wrapText(request.text, font, measurers.text)
  const box =
    request.body === "rich" && request.runs
      ? measurers.rich(request.runs, font)
      : { width: wrapped.width, height: wrapped.lines.length * lineHeight }
  const floor = request.text.trim() ? MIN_WIDTH : EMPTY_WIDTH

  let width = Math.max(Math.ceil(box.width) + padding.x * 2, floor)
  if (request.isTask) {
    width += TASK_EXTRA
  }
  if (request.isRef) {
    width += REF_EXTRA
  }
  if (request.badge) {
    width += Math.ceil(measurers.text(request.badge, BADGE_SIZE, 500)) + BADGE_GAP
  }
  if (request.isCollapsed) {
    width += COLLAPSED_EXTRA
  }

  return {
    width,
    height: Math.ceil(box.height) + padding.y * 2,
    lines: wrapped.lines,
    font,
    lineHeight,
    padding,
  }
}

// Lines are not wrapped because indentation makes source readable.
function measureCode(source: string, font: Font, mono: TextMeasurer): MeasuredNode {
  const all = source.split("\n")
  const lines = all.length > CODE_LINES ? all.slice(0, CODE_LINES) : all
  const lineHeight = lineHeightOf(font)

  let widest = 0
  for (const line of lines) {
    widest = Math.max(widest, mono(line, font.size, font.weight))
  }

  return {
    width: Math.max(Math.ceil(Math.min(widest, font.maxWidth)) + CODE_PAD.x * 2, EMPTY_WIDTH),
    height: lines.length * lineHeight + CODE_PAD.y * 2,
    lines,
    font,
    lineHeight,
    padding: CODE_PAD,
  }
}

