/**
 * A run list, written into a host as the DOM the notes editor draws the same runs as.
 *
 * The marks nest in the order the notes schema ranks them, outermost first, so a run that is bold and
 * a link is `strong > a` here as it is in a note, and the mark stylesheet the two share lands on the
 * same tree. Neighbouring runs share the wrappers they have in common.
 *
 * An equation and a fraction are the atoms the notes views draw, filled by the same KaTeX call, so a
 * map and a note typeset one formula identically.
 *
 * Display only. A link is an anchor so the link rule colours it, but nothing here follows one: the
 * canvas owns every press on a node. An address that fails the notes safety rule gets no `href` at
 * all, which is the same gate the notes link mark renders through.
 *
 * Framework free on purpose. The measurer renders runs into an offscreen host to read their box and
 * the label renders them onto the canvas, and the box read is the box drawn only if both go through
 * one function.
 */

import { renderMath } from "@/notes/editor/atoms/katex"
import { isSafeUrl } from "@/notes/editor/schema/safe-url"
import type { InlineSpan, TextStyle } from "@/notes/model/types"

export function renderRuns(host: HTMLElement, runs: readonly InlineSpan[]): void {
  host.replaceChildren()
  // Wrappers still open from the previous run, reused by a run with the same outer marks.
  const open: { key: string; element: HTMLElement }[] = []
  for (const run of runs) {
    const marks = marksOf(run.style)
    let shared = 0
    while (shared < open.length && shared < marks.length && open[shared].key === marks[shared].key) shared++
    open.length = shared
    for (const mark of marks.slice(shared)) {
      const element = mark.make()
      ;(open.length > 0 ? open[open.length - 1].element : host).appendChild(element)
      open.push({ key: mark.key, element })
    }
    ;(open.length > 0 ? open[open.length - 1].element : host).appendChild(leafOf(run))
  }
}

/** The run's own content before any mark wraps it. A break inside text stays a character. */
function leafOf(run: InlineSpan): Node {
  switch (run.kind) {
    case "text":
      return document.createTextNode(run.text)
    case "equation": {
      const atom = document.createElement("span")
      atom.className = "notes-atom notes-equation"
      renderMath(atom, run.latex, run.latex)
      return atom
    }
    case "fraction": {
      const atom = document.createElement("span")
      atom.className = "notes-atom notes-fraction"
      // A denominator at or below zero has no rendering; the notes view clamps it the same way.
      const numerator = Number(run.numerator) || 0
      const denominator = run.denominator > 0 ? run.denominator : 1
      renderMath(atom, `\\frac{${String(numerator)}}{${String(denominator)}}`, `${String(numerator)}/${String(denominator)}`)
      return atom
    }
  }
}

interface Mark {
  /** Two runs share a wrapper only when its key matches. */
  key: string
  make: () => HTMLElement
}

/** The run's marks in the schema's rank order, outermost first. */
function marksOf(style: TextStyle): Mark[] {
  const marks: Mark[] = []
  const tag = (name: string): Mark => ({ key: name, make: () => document.createElement(name) })
  if (style.code) marks.push(tag("code"))
  if (style.bold) marks.push(tag("strong"))
  if (style.italic) marks.push(tag("em"))
  if (style.subscript) marks.push(tag("sub"))
  if (style.superscript) marks.push(tag("sup"))
  if (style.underline) marks.push(tag("u"))
  if (style.strikethrough) marks.push(tag("s"))
  if (style.highlight) marks.push(tag("mark"))
  if (style.backgroundColor) {
    const token = style.backgroundColor
    marks.push({ key: `bg:${token}`, make: () => swatch("data-bg-swatch", token) })
  }
  if (style.foregroundColor) {
    const token = style.foregroundColor
    marks.push({ key: `fg:${token}`, make: () => swatch("data-fg-swatch", token) })
  }
  if (style.linkUrl) {
    const url = style.linkUrl
    marks.push({
      key: `a:${url}`,
      make: () => {
        const anchor = document.createElement("a")
        if (isSafeUrl(url)) {
          anchor.setAttribute("href", url)
        }
        anchor.setAttribute("rel", "noopener noreferrer")
        // An anchor is natively draggable, and a press on a linked word has to start the node's drag,
        // not a drag of its address.
        anchor.setAttribute("draggable", "false")
        return anchor
      },
    })
  }
  return marks
}

function swatch(attribute: string, token: string): HTMLElement {
  const span = document.createElement("span")
  span.setAttribute(attribute, token)
  return span
}
