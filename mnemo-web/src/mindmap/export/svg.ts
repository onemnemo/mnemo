import { drawingFor } from "../canvas/edge-drawing"
import { anchorsFor, boxOf, edgeShape, isFilled, strokeToPathData } from "../canvas/edge-paths"
import { dashAttribute, strokeStyleFor } from "../canvas/edge-style"
import { shapePath } from "../canvas/shape-path"
import { arrowCapPoints, dotRadius, type CapDraw } from "../scene/cap-geometry"
import { lineLabelPoint } from "../scene/element-geometry"
import { lineDrawing } from "../scene/line-geometry"
import { bodyOf, imageRefOf, refGlyphOf, runsOf, type ImageRef } from "../scene/content"
import { FONT_FAMILY, MONO_FAMILY, type TextMeasurer } from "../scene/measure"
import { accentOf } from "../scene/branch"
import { mixColor, washOf } from "../scene/tokens"
import { boundsOf, type Scene, type SceneEdge, type SceneElement, type SceneLine } from "../model/scene"
import type { CanvasImageContent, CodeContent, FrameContent, ShapeContent, ShapeType } from "../model/document"
import { sliceRuns, type Fragment } from "./rich-text"

export const EXPORT_MARGIN = 48

export interface SvgOptions {
  readonly color: (css: string) => string
  readonly measure: TextMeasurer
  readonly measureMono: TextMeasurer
  readonly background: string | null
  readonly margin?: number
  readonly style?: string
  readonly image?: (assetId: string) => string | null
}

export interface SvgPicture {
  readonly markup: string
  readonly width: number
  readonly height: number
}

interface Paint {
  readonly color: (css: string) => string
  readonly measure: TextMeasurer
  readonly measureMono: TextMeasurer
  readonly image?: (assetId: string) => string | null
}

function withoutEmptyImages(scene: Scene): Scene {
  const kept = scene.elements.filter(
    (element) => element.content.$type !== "canvasImage" || !!(element.content as CanvasImageContent).assetId,
  )
  return kept.length === scene.elements.length ? scene : { ...scene, elements: kept }
}

function frameOf(scene: Scene, margin: number) {
  const bounds = boundsOf(scene.elements)
  return {
    minX: bounds.minX - margin,
    minY: bounds.minY - margin,
    width: Math.max(1, Math.ceil(bounds.maxX - bounds.minX + margin * 2)),
    height: Math.max(1, Math.ceil(bounds.maxY - bounds.minY + margin * 2)),
  }
}

export function pictureSize(drawn: Scene, margin = EXPORT_MARGIN): { width: number; height: number } | null {
  const scene = withoutEmptyImages(drawn)
  if (scene.elements.length === 0) {
    return null
  }
  const { width, height } = frameOf(scene, margin)
  return { width, height }
}

export function emitSvg(drawn: Scene, options: SvgOptions): SvgPicture | null {
  const scene = withoutEmptyImages(drawn)
  if (scene.elements.length === 0) {
    return null
  }

  const margin = options.margin ?? EXPORT_MARGIN
  const { minX, minY, width, height } = frameOf(scene, margin)

  const paint: Paint = {
    color: options.color,
    measure: options.measure,
    measureMono: options.measureMono,
    image: options.image,
  }
  const boxes = new Map(scene.elements.map((element) => [element.id, element]))

  const body: string[] = []
  // Edges are drawn first. Otherwise a branch would cover the label.
  for (const edge of scene.edges) {
    const from = boxes.get(edge.fromId)
    const to = boxes.get(edge.toId)
    if (from && to) {
      body.push(emitEdge(edge, from, to, paint))
    }
  }
  for (const element of scene.elements) {
    body.push(emitElement(element, paint))
  }

  const defs: string[] = []
  if (options.style) {
    defs.push(`<style>${options.style}</style>`)
  }
  if (scene.elements.some((element) => element.isRoot && element.nodeShape === "card")) {
    defs.push(ROOT_SHADOW)
  }

  const markup =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"` +
    ` viewBox="${n(minX)} ${n(minY)} ${width} ${height}">` +
    (defs.length > 0 ? `<defs>${defs.join("")}</defs>` : "") +
    (options.background === null
      ? ""
      : `<rect x="${n(minX)}" y="${n(minY)}" width="${width}" height="${height}" fill="${paint.color(
          options.background,
        )}"/>`) +
    body.join("") +
    "</svg>"

  return { markup, width, height }
}

const ROOT_SHADOW =
  '<filter id="mm-root-shadow" x="-25%" y="-25%" width="150%" height="150%">' +
  '<feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.14"/></filter>'

function emitEdge(edge: SceneEdge, from: SceneElement, to: SceneElement, paint: Paint): string {
  const anchors = anchorsFor(boxOf(from), boxOf(to))
  const { stroke, caps } = drawingFor(edge, anchors)
  const style = strokeStyleFor(edge)
  const color = paint.color(style.color)
  const out: string[] = []

  if (stroke && isFilled(stroke)) {
    out.push(`<path d="${strokeToPathData(stroke)}" fill="${color}"/>`)
  } else {
    const dash = dashAttribute(style.dash)
    if (stroke) {
      out.push(
        `<path d="${strokeToPathData(stroke)}" fill="none" stroke="${color}" stroke-width="${n(style.width)}"` +
          ` stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ""}/>`,
      )
    }

    // Caps are drawn as geometry. Arrowheads then keep the branch colour in any viewer.
    for (const cap of caps) out.push(emitCap(cap, style.width, color))
  }

  if (edge.label) {
    const at = edgeShape(edge.routing ?? "curve", anchors).label
    out.push(emitPill(edge.label, at.x, at.y, LABEL, paint))
  }

  return out.join("")
}

function emitCap(cap: CapDraw, width: number, color: string): string {
  if (cap.kind === "arrow") {
    const points = arrowCapPoints(cap, width)
      .map((point) => `${n(point.x)},${n(point.y)}`)
      .join(" ")
    return `<polygon points="${points}" fill="${color}"/>`
  }
  return `<circle cx="${n(cap.x)}" cy="${n(cap.y)}" r="${n(dotRadius(width))}" fill="${color}"/>`
}

function emitElement(element: SceneElement, paint: Paint): string {
  if (element.kind === "frame") {
    return emitFrame(element, paint)
  }
  if (element.rotation) {
    const cx = element.x + element.width / 2
    const cy = element.y + element.height / 2
    return `<g transform="rotate(${n(element.rotation)} ${n(cx)} ${n(cy)})">${emitStraight(element, paint)}</g>`
  }
  return emitStraight(element, paint)
}

function emitStraight(element: SceneElement, paint: Paint): string {
  const accent = accentOf(element)
  const out: string[] = [emitBox(element, accent, paint)]

  if (element.content.$type === "task") {
    out.push(emitCheckbox(element, accent, paint))
  }

  const image = imageRefOf(element.content)
  out.push(image ? emitImage(element, image, paint) : emitBody(element, paint))

  if (element.refBadge) {
    const y = element.y + element.height / 2
    const right = element.x + element.width - 6
    out.push(emitPill(element.refBadge, right, y, badgeStyle(accent), paint, "end"))
  }

  const language = codeLanguage(element)
  if (language) {
    out.push(
      emitPill(
        language,
        element.x + element.width - element.padding.x,
        element.y + element.padding.y + 6.5,
        { ...CODE_CHIP, fill: surfaceOf(element) },
        paint,
        "end",
      ),
    )
  }

  if (element.hiddenCount > 0) {
    out.push(
      emitPill(
        String(element.hiddenCount),
        element.x + element.width + 4,
        element.y + element.height / 2,
        badgeStyle(accent, 10, 15),
        paint,
        "start",
      ),
    )
  }

  return out.filter(Boolean).join("")
}

function emitBox(element: SceneElement, accent: string | undefined, paint: Paint): string {
  const { x, y, width, height } = element

  if (element.kind === "shape") {
    return emitShape(element, accent, paint)
  }
  if (element.kind === "text" || element.kind === "image") {
    return ""
  }

  const radius = element.isRoot ? 14 : 10

  switch (element.nodeShape) {
    case "plain": {
      const weight = element.underline ?? 2
      const line = y + height - weight / 2
      return (
        `<line x1="${n(x)}" y1="${n(line)}" x2="${n(x + width)}" y2="${n(line)}"` +
        ` stroke="${paint.color(accent ?? "var(--line)")}" stroke-width="${n(weight)}"/>`
      )
    }
    case "pill":
      return rect(x, y, width, height, height / 2, {
        fill: fillOf(element, paint),
        ring: accent ? paint.color(mixColor(accent, 16)) : undefined,
      })
    case "outline":
      return rect(x, y, width, height, radius, { ring: paint.color(accent ?? "var(--line)") })
    default:
      if (element.isRoot) {
        return rect(x, y, width, height, radius, {
          fill: fillOf(element, paint),
          ring: paint.color(mixColor(accent ?? "var(--line)", 32)),
          filter: "url(#mm-root-shadow)",
        })
      }
      return rect(x, y, width, height, radius, {
        fill: fillOf(element, paint),
        ring: paint.color(accent ? mixColor(accent, 32) : "var(--line-soft)"),
      })
  }
}

function emitShape(element: SceneElement, accent: string | undefined, paint: Paint): string {
  if (element.line) {
    return emitLine(element, element.line, accent, paint)
  }
  const shape = shapeOf(element)
  const color = paint.color(accent ?? "var(--line)")
  const path =
    `<path d="${shapePath(shape, element.width, element.height)}"` +
    ` fill="${paint.color(element.fill ?? "var(--canvas)")}"` +
    ` stroke="${color}" stroke-width="1.5" stroke-linejoin="round"/>`

  return `<g transform="translate(${n(element.x)}, ${n(element.y)})">${path}</g>`
}

function emitLine(element: SceneElement, line: SceneLine, accent: string | undefined, paint: Paint): string {
  const color = paint.color(accent ?? "var(--line)")
  const drawing = lineDrawing(line)
  const path = drawing.stroke
    ? `<path d="${drawing.stroke}" fill="none" stroke="${color}"` +
      ` stroke-width="${n(line.thickness)}" stroke-linecap="round"/>`
    : ""
  const caps = drawing.caps.map((cap) => emitCap(cap, line.thickness, color)).join("")
  return `<g transform="translate(${n(element.x)}, ${n(element.y)})">${path}${caps}</g>`
}

function emitFrame(element: SceneElement, paint: Paint): string {
  const hue = accentOf(element)
  const title = (element.content as FrameContent).title ?? ""
  const color = paint.color(hue ? mixColor(hue, 55) : "var(--line)")

  const border = rect(element.x, element.y, element.width, element.height, 16, {
    ring: color,
    dash: "4 3",
  })

  const label = paint.color(hue ?? "var(--ink-2)")
  const head = element.y + 9.5
  const text =
    emitText(title, element.x + 12, head, {
      family: FONT_FAMILY,
      size: 11,
      weight: 500,
      fill: label,
      letterSpacing: "0.01em",
    }) +
    emitText(String(element.childCount), element.x + 12 + paint.measure(title, 11, 500) + 6, head, {
      family: FONT_FAMILY,
      size: 11,
      weight: 500,
      fill: paint.color("var(--ink-3)"),
      letterSpacing: "0.01em",
    })

  return border + text
}

function emitCheckbox(element: SceneElement, accent: string | undefined, paint: Paint): string {
  const color = paint.color(accent ?? "var(--line)")
  const x = element.x + 8
  const y = element.y + (element.height - 13) / 2
  const box = rect(x, y, 13, 13, 4, { ring: color, ringWidth: 1.5 })

  if (!isDone(element)) {
    return box
  }

  return (
    box +
    `<g transform="translate(${n(x + 2)}, ${n(y + 2)}) scale(0.375)">` +
    `<path d="M20 6 9 17 4 12" fill="none" stroke="${color}" stroke-width="2.5"` +
    ' stroke-linecap="round" stroke-linejoin="round"/></g>'
  )
}

function emitBody(element: SceneElement, paint: Paint): string {
  const { text } = element
  if (text.lines.length === 0) {
    return ""
  }

  const body = bodyOf(element.content)
  const done = isDone(element)
  const faded = done || element.refMissing === true
  const fill = paint.color(faded ? "var(--ink-3)" : (element.textColor ?? "var(--ink)"))
  const centred = element.isRoot || element.kind === "shape"
  const lineLabel = element.line ? lineLabelPoint(element.line) : null

  const inner = element.nodeShape === "plain" ? element.height - (element.underline ?? 2) : element.height
  const top = lineLabel
    ? element.y + lineLabel.y - text.lines.length * text.lineHeight / 2
    : element.y + (inner - text.lines.length * text.lineHeight) / 2

  const style: TextStyle = {
    family: body === "code" ? MONO_FAMILY : FONT_FAMILY,
    size: text.fontSize,
    weight: text.fontWeight,
    fill,
    letterSpacing: body === "code" ? undefined : text.letterSpacing,
    strike: done,
    italic: element.refMissing === true,
  }

  const anchor = centred ? "middle" : "start"
  const x = lineLabel
    ? element.x + lineLabel.x
    : centred
      ? element.x + element.width / 2
      : element.x + element.padding.x + leadInset(element)

  const runs = body === "rich" ? runsOf(element.content) : null
  const pieces = runs ? sliceRuns(runs, text.lines) : null
  const lines = text.lines
    .map((line, index) => {
      const y = top + (index + 0.5) * text.lineHeight
      return pieces ? emitFragments(pieces[index], x, y, style, anchor, paint) : emitText(line, x, y, style, anchor)
    })
    .join("")

  if (body !== "code") {
    return lines
  }
  const clip = `mm-clip-${safeId(element.id)}`
  return (
    `<clipPath id="${clip}"><rect x="${n(element.x)}" y="${n(element.y)}" width="${n(element.width)}"` +
    ` height="${n(element.height)}"/></clipPath>` +
    `<g clip-path="url(#${clip})">${lines}</g>`
  )
}

function emitImage(element: SceneElement, image: ImageRef, paint: Paint): string {
  const { x, y, width, height } = element
  const href = paint.image?.(image.assetId) ?? null
  if (!href) {
    return rect(x, y, width, height, 6, {
      fill: paint.color("var(--frame-hover)"),
      ring: paint.color("var(--line)"),
      dash: "4 3",
    })
  }

  const clip = `mm-img-${safeId(element.id)}`
  const crop = image.crop
  const source = crop
    ? {
        x: x - (crop.x * width) / crop.w,
        y: y - (crop.y * height) / crop.h,
        width: width / crop.w,
        height: height / crop.h,
      }
    : { x, y, width, height }
  return (
    `<clipPath id="${clip}"><rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" rx="6"/></clipPath>` +
    `<image clip-path="url(#${clip})" x="${n(source.x)}" y="${n(source.y)}" width="${n(source.width)}" height="${n(source.height)}"` +
    ` preserveAspectRatio="none" href="${escape(href)}"/>` +
    rect(x, y, width, height, 6, { ring: paint.color("var(--line-soft)") })
  )
}

interface RectStyle {
  readonly fill?: string
  readonly ring?: string
  readonly ringWidth?: number
  readonly dash?: string
  readonly filter?: string
}

function rect(x: number, y: number, width: number, height: number, radius: number, style: RectStyle): string {
  const w = style.ring ? (style.ringWidth ?? 1) : 0
  const inset = w / 2
  const rx = Math.max(0, Math.min(radius - inset, (width - w) / 2, (height - w) / 2))

  return (
    `<rect x="${n(x + inset)}" y="${n(y + inset)}" width="${n(Math.max(0, width - w))}"` +
    ` height="${n(Math.max(0, height - w))}" rx="${n(rx)}" fill="${style.fill ?? "none"}"` +
    (style.ring ? ` stroke="${style.ring}" stroke-width="${n(w)}"` : "") +
    (style.dash ? ` stroke-dasharray="${style.dash}"` : "") +
    (style.filter ? ` filter="${style.filter}"` : "") +
    "/>"
  )
}

interface TextStyle {
  readonly family: string
  readonly size: number
  readonly weight: number
  readonly fill: string
  readonly letterSpacing?: string
  readonly strike?: boolean
  readonly italic?: boolean
}

function emitText(
  text: string,
  x: number,
  y: number,
  style: TextStyle,
  anchor: "start" | "middle" | "end" = "start",
): string {
  if (!text) {
    return ""
  }
  return openText(x, y, style, anchor) + escape(text) + "</text>"
}

function openText(x: number, y: number, style: TextStyle, anchor: "start" | "middle" | "end"): string {
  return (
    `<text x="${n(x)}" y="${n(y)}" font-family="${escape(style.family)}" font-size="${n(style.size)}"` +
    ` font-weight="${style.weight}" fill="${style.fill}" dominant-baseline="central"` +
    (anchor === "start" ? "" : ` text-anchor="${anchor}"`) +
    (style.letterSpacing && style.letterSpacing !== "normal"
      ? ` letter-spacing="${escape(style.letterSpacing)}"`
      : "") +
    (style.family === MONO_FAMILY ? ' font-variant-ligatures="none"' : "") +
    (style.italic ? ' font-style="italic"' : "") +
    (style.strike ? ' text-decoration="line-through"' : "") +
    ' xml:space="preserve">'
  )
}

function emitFragments(
  fragments: readonly Fragment[],
  x: number,
  y: number,
  style: TextStyle,
  anchor: "start" | "middle" | "end",
  paint: Paint,
): string {
  if (fragments.length === 0) {
    return ""
  }
  const spans = fragments
    .map((piece) => `<tspan${fragmentAttributes(piece, style, paint)}>${escape(piece.text)}</tspan>`)
    .join("")
  return openText(x, y, style, anchor) + spans + "</text>"
}

function fragmentAttributes(piece: Fragment, base: TextStyle, paint: Paint): string {
  let out = ""
  if (piece.bold) {
    out += ' font-weight="700"'
  }
  if (piece.italic && !base.italic) {
    out += ' font-style="italic"'
  }
  // A strike is restated when a line lacks one. A span decoration replaces the line decoration.
  if (piece.underline || (piece.strike && !base.strike)) {
    const decoration = [piece.underline ? "underline" : "", piece.strike || base.strike ? "line-through" : ""]
    out += ` text-decoration="${decoration.filter(Boolean).join(" ")}"`
  }
  if (piece.code) {
    out += ` font-family="${escape(MONO_FAMILY)}" font-variant-ligatures="none"`
  }
  if (piece.superscript || piece.subscript) {
    out += ` baseline-shift="${piece.superscript ? "super" : "sub"}" font-size="${n(base.size * 0.75)}"`
  }
  const ink = piece.swatch ? swatchInk(piece.swatch) : piece.link ? "var(--text-color-swatch-3)" : null
  if (ink) {
    out += ` fill="${paint.color(ink)}"`
  }
  return out
}

function swatchInk(token: string): string | null {
  const match = /^swatch(\d+)$/.exec(token)
  return match ? `var(--text-color-swatch-${match[1]})` : null
}

interface PillStyle {
  readonly size: number
  readonly height: number
  readonly padding: number
  readonly radius: number
  readonly weight: number
  readonly fill: string
  readonly text: string
  readonly ring?: string
  readonly mono?: boolean
}

function emitPill(
  text: string,
  x: number,
  y: number,
  style: PillStyle,
  paint: Paint,
  anchor: "start" | "middle" | "end" = "middle",
): string {
  const measure = style.mono ? paint.measureMono : paint.measure
  const width = measure(text, style.size, style.weight) + style.padding * 2
  const left = anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2
  const top = y - style.height / 2

  return (
    rect(left, top, width, style.height, style.radius, {
      fill: paint.color(style.fill),
      ring: style.ring ? paint.color(style.ring) : undefined,
    }) +
    emitText(
      text,
      left + width / 2,
      y,
      {
        family: style.mono ? MONO_FAMILY : FONT_FAMILY,
        size: style.size,
        weight: style.weight,
        fill: paint.color(style.text),
      },
      "middle",
    )
  )
}

const LABEL: PillStyle = {
  size: 10.5,
  height: 16,
  padding: 6,
  radius: 8,
  weight: 400,
  fill: "var(--canvas)",
  text: "var(--ink-2)",
  ring: "var(--line-soft)",
}

const CODE_CHIP: PillStyle = {
  size: 9.5,
  height: 13,
  padding: 4,
  radius: 3,
  weight: 400,
  fill: "var(--canvas)",
  text: "var(--ink-3)",
  mono: true,
}

function badgeStyle(accent: string | undefined, size = 9.5, height = 14): PillStyle {
  return {
    size,
    height,
    padding: 6,
    radius: height / 2,
    weight: 500,
    fill: accent ?? "var(--ink-3)",
    text: "var(--canvas)",
  }
}

function leadInset(element: SceneElement): number {
  const refGlyph = refGlyphOf(element.content)
  let lead = refGlyph ? 20 : element.icon ? 21 : 0
  if (element.content.$type === "task") {
    lead += 21
  }
  return lead
}

function fillOf(element: SceneElement, paint: Paint): string {
  const wash = washOf(accentOf(element))
  if (element.nodeShape === "pill" && wash) {
    return paint.color(wash)
  }
  return element.fill ? paint.color(element.fill) : "none"
}

function surfaceOf(element: SceneElement): string {
  const wash = washOf(accentOf(element))
  if (element.nodeShape === "pill" && wash) {
    return wash
  }
  return element.fill ?? "var(--canvas)"
}

function isDone(element: SceneElement): boolean {
  return element.content.$type === "task" && (element.content as { done?: boolean }).done === true
}

function codeLanguage(element: SceneElement): string | null {
  if (element.content.$type !== "code") {
    return null
  }
  return (element.content as CodeContent).language?.trim() || null
}

function shapeOf(element: SceneElement): ShapeType {
  return (element.content as ShapeContent).shape ?? "rectangle"
}

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
}

function escape(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character])
}

function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, "_")
}

function n(value: number): number {
  return Math.round(value * 100) / 100
}
