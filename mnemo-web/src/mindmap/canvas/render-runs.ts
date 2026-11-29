/**
 * Atoms use the notes KaTeX call. A map and a note typeset one formula the same way.
 */

import { renderMath } from "@/notes/editor/atoms/katex"
import { isSafeUrl } from "@/notes/editor/schema/safe-url"
import type { InlineSpan, TextStyle } from "@/notes/model/types"

export function renderRuns(host: HTMLElement, runs: readonly InlineSpan[]): void {
  host.replaceChildren()
  // Wrappers still open from the previous run are reused when the outer marks match.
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
      // The notes view clamps a denominator at or below zero to one. This does too.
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

/** The run's marks in schema rank order. Outermost first. */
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
        // Anchors are draggable by default. A press on a link then starts the node drag.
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
