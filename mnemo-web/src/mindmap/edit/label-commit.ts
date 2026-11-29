import type { InlineSpan } from "@/notes/model/types"

import { contentText, type ElementContent } from "../model/document"
import { flattenRuns, plainRuns, sameRuns, trimRuns, withRuns } from "../model/runs"
import { runsOf } from "../scene/content"

export type FieldResult = { text: string } | { runs: InlineSpan[] } | null

export type LabelCommit =
  | { readonly kind: "none" }
  | { readonly kind: "delete" }
  | { readonly kind: "set"; readonly patch: { t: string } | { content: ElementContent } }

const NONE: LabelCommit = { kind: "none" }
const DELETE: LabelCommit = { kind: "delete" }

export function labelCommit(
  content: ElementContent | undefined,
  wasBlank: boolean,
  result: FieldResult,
): LabelCommit {
  if (result === null) {
    return NONE
  }
  if ("runs" in result) {
    return runsCommit(content, wasBlank, trimRuns(result.runs))
  }
  return textCommit(content, wasBlank, result.text.trim())
}

function textCommit(content: ElementContent | undefined, wasBlank: boolean, typed: string): LabelCommit {
  if (typed === "") {
    return wasBlank ? DELETE : NONE
  }
  if (content && typed === (contentText(content) ?? "")) {
    return NONE
  }
  return { kind: "set", patch: { t: typed } }
}

function runsCommit(content: ElementContent | undefined, wasBlank: boolean, runs: InlineSpan[]): LabelCommit {
  const text = flattenRuns(runs)
  if (text.trim() === "") {
    return wasBlank ? DELETE : NONE
  }
  if (content && sameRuns(runs, runsOf(content) ?? plainRuns(contentText(content) ?? ""))) {
    return NONE
  }
  if (isPlain(runs)) {
    return { kind: "set", patch: { t: text.trim() } }
  }
  const next = content ? withRuns(content, runs) : null
  return { kind: "set", patch: next ? { content: next } : { t: text.trim() } }
}

function isPlain(runs: readonly InlineSpan[]): boolean {
  return runs.length === 1 && runs[0].kind === "text" && sameRuns(runs, plainRuns(runs[0].text))
}
