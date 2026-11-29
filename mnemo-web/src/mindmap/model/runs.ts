import type { InlineSpan } from "@/notes/model/types"

import type { ElementContent } from "./document"

export function flattenRuns(runs: readonly InlineSpan[]): string {
  let out = ""
  for (const run of runs) {
    switch (run.kind) {
      case "text":
        out += run.text
        break
      case "equation":
        out += run.latex
        break
      case "fraction":
        out += `${run.numerator}/${run.denominator}`
        break
    }
  }
  return out
}

export function plainRuns(text: string): InlineSpan[] {
  return [{ kind: "text", text, style: { ...defaultStyle } }]
}

export function sameRuns(a: readonly InlineSpan[], b: readonly InlineSpan[]): boolean {
  if (a.length !== b.length) {
    return false
  }
  for (let index = 0; index < a.length; index += 1) {
    if (!sameRun(a[index], b[index])) {
      return false
    }
  }
  return true
}

export function runsKey(runs: readonly InlineSpan[]): string {
  let out = ""
  for (const run of runs) {
    switch (run.kind) {
      case "text":
        out += `t${run.text.length}:${run.text}`
        break
      case "equation":
        out += `e${run.latex.length}:${run.latex}`
        break
      case "fraction":
        out += `f${run.numerator}/${run.denominator}`
        break
    }
    for (const key of Object.keys(defaultStyle) as (keyof typeof defaultStyle)[]) {
      const value = run.style[key] ?? defaultStyle[key]
      if (value !== defaultStyle[key]) {
        out += `|${key}=${String(value)}`
      }
    }
    out += ";"
  }
  return out
}

function sameRun(a: InlineSpan, b: InlineSpan): boolean {
  if (a.kind !== b.kind || !sameStyle(a.style, b.style)) {
    return false
  }
  switch (a.kind) {
    case "text":
      return a.text === (b as typeof a).text
    case "equation":
      return a.latex === (b as typeof a).latex
    case "fraction":
      return a.numerator === (b as typeof a).numerator && a.denominator === (b as typeof a).denominator
  }
}

function sameStyle(a: InlineSpan["style"], b: InlineSpan["style"]): boolean {
  for (const key of Object.keys(defaultStyle) as (keyof typeof defaultStyle)[]) {
    if ((a[key] ?? defaultStyle[key]) !== (b[key] ?? defaultStyle[key])) {
      return false
    }
  }
  return true
}

const defaultStyle: InlineSpan["style"] = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  highlight: false,
  backgroundColor: null,
  foregroundColor: null,
  linkUrl: null,
  suppressAutoLink: false,
  subscript: false,
  superscript: false,
}

export function trimRuns(runs: readonly InlineSpan[]): InlineSpan[] {
  const out = runs.map((run) => ({ ...run }))
  while (out.length > 0) {
    const first = out[0]
    if (first.kind !== "text") {
      break
    }
    first.text = first.text.replace(/^\s+/u, "")
    if (first.text.length > 0) {
      break
    }
    out.shift()
  }
  while (out.length > 0) {
    const last = out[out.length - 1]
    if (last.kind !== "text") {
      break
    }
    last.text = last.text.replace(/\s+$/u, "")
    if (last.text.length > 0) {
      break
    }
    out.pop()
  }
  return out
}

export function canHoldRuns(content: ElementContent): boolean {
  switch (content.$type) {
    case "text":
    case "task":
    case "shape":
    case "freeText":
    case "math":
      return true
    default:
      return false
  }
}

export function withRuns(content: ElementContent, runs: InlineSpan[]): ElementContent | null {
  switch (content.$type) {
    case "text":
    case "task":
    case "shape":
    case "freeText":
      return { ...content, runs, text: flattenRuns(runs) }
    case "math":
      return { $type: "text", runs, text: flattenRuns(runs) }
    default:
      return null
  }
}
