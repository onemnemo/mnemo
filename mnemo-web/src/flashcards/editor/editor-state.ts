import type { CardType } from "@/api/types"

// Matches IFlashcardCardService.MaxAttachmentsPerSide in Mnemo.Core.
export const MAX_ATTACHMENTS_PER_SIDE = 3

export const IMAGE_ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml"

// A half-typed marker counts here so it can save and show literally in the deck table.
const CLOZE_HEAD_SOURCE = String.raw`\{\{c(\d+)::`
// Separate copies because a shared /g regex keeps lastIndex between calls.
const CLOZE_HEAD = new RegExp(CLOZE_HEAD_SOURCE)
const CLOZE_HEAD_GLOBAL = new RegExp(CLOZE_HEAD_SOURCE, "g")

export function hasClozeMarker(text: string): boolean {
  return CLOZE_HEAD.test(text)
}

// Deleting c2 from c1 and c3 still yields c4.
export function nextClozeOrdinal(text: string): number {
  let max = 0
  for (const match of text.matchAll(CLOZE_HEAD_GLOBAL)) {
    const value = Number.parseInt(match[1], 10)
    if (Number.isFinite(value) && value > max) max = value
  }
  return max + 1
}

export interface TextEdit {
  text: string
  caret: number
}

// There is no toggle off. Bold twice gives ****text****.
export function wrapWithMarker(text: string, start: number, end: number, marker: string): TextEdit {
  const selected = end > start ? text.slice(start, end) : ""
  const wrapped = `${marker}${selected}${marker}`
  return {
    text: text.slice(0, start) + wrapped + text.slice(end),
    caret: selected.length > 0 ? start + wrapped.length : start + marker.length,
  }
}

export function wrapAround(text: string, start: number, end: number, before: string, after: string): TextEdit {
  const selected = end > start ? text.slice(start, end) : ""
  const wrapped = `${before}${selected}${after}`
  return {
    text: text.slice(0, start) + wrapped + text.slice(end),
    caret: selected.length > 0 ? start + wrapped.length : start + before.length,
  }
}

export function wrapCloze(text: string, start: number, end: number): TextEdit {
  const ordinal = nextClozeOrdinal(text)
  const selected = end > start ? text.slice(start, end) : ""
  const wrapped = `{{c${ordinal}::${selected}}}`
  return {
    text: text.slice(0, start) + wrapped + text.slice(end),
    caret: selected.length > 0 ? start + wrapped.length : start + wrapped.indexOf("::") + 2,
  }
}

export function canSaveCard(input: {
  deckId: string | null
  type: CardType
  front: string
  back: string
}): boolean {
  if (!input.deckId) return false
  if (!input.front.trim() || !input.back.trim()) return false
  return input.type !== "cloze" || hasClozeMarker(input.front)
}

export function addTag(tags: string[], raw: string): string[] {
  const trimmed = raw.trim()
  if (!trimmed) return tags
  if (tags.some((tag) => tag.toLowerCase() === trimmed.toLowerCase())) return tags
  return [...tags, trimmed]
}

export function attachmentSizeLabel(displayName: string, sizeBytes: number): string {
  // Never zero so a tiny file reads as 1 KB.
  const kb = Math.max(1, Math.round(sizeBytes / 1024))
  return `${displayName}, ${kb} KB`
}

export interface CardDraftSnapshot {
  front: string
  back: string
  tags: string[]
  attachmentKeys: string[]
}

export function snapshotDraft(input: {
  front: string
  back: string
  tags: string[]
  attachments: { key: string }[]
}): CardDraftSnapshot {
  return {
    front: input.front,
    back: input.back,
    tags: [...input.tags],
    attachmentKeys: input.attachments.map((attachment) => attachment.key),
  }
}

function sameStrings(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

// The baseline is the last hydrate or last successful save.
export function draftIsDirty(baseline: CardDraftSnapshot, current: CardDraftSnapshot): boolean {
  return (
    baseline.front !== current.front ||
    baseline.back !== current.back ||
    !sameStrings(baseline.tags, current.tags) ||
    !sameStrings(baseline.attachmentKeys, current.attachmentKeys)
  )
}
