import type { CardTypeDto } from "@/api/types"
import type { IconName } from "@/components/icon/icon-registry"

import { asFactLike, type FactDraft } from "./fact-draft"
import { CLOZE_GENERATOR, OCCLUSION_GENERATOR, dormant, fieldsUsed } from "./generation"

/** The cards that wait on a field being filled, and the line that names them. */
export interface FieldWaiting {
  count: number
  tip: string
}

/** The fields no always-firing card reads, so a card can be saved without them. */
export function optionalFieldIds(type: CardTypeDto): Set<string> {
  if (type.generator === OCCLUSION_GENERATOR) return new Set()
  const source = type.generateFrom || type.sortFieldId
  if (type.generator === CLOZE_GENERATOR) return new Set(type.fields.filter((field) => field.id !== source).map((field) => field.id))
  const read = new Set(
    type.layouts
      .filter((layout) => !layout.requires)
      .flatMap((layout) => [...fieldsUsed(layout.front), ...fieldsUsed(layout.back)])
      .map((name) => name.trim().toLowerCase()),
  )
  return new Set(type.fields.filter((field) => !read.has(field.name.trim().toLowerCase())).map((field) => field.id))
}

/** The glyph a type wears in the header menu, from what it makes rather than what it is called. */
export function typeIcon(type: CardTypeDto): IconName {
  if (type.generator === OCCLUSION_GENERATOR) return "image"
  if (type.generator === CLOZE_GENERATOR) return "braces"
  return type.layouts.length > 1 ? "arrow-left-right" : "rectangle-horizontal"
}

/**
 * Per field, how many cards are held back until it has text and a line naming them. `tipFor` words
 * one held back card from the field it waits on and its layout.
 */
export function waitingFields(
  type: CardTypeDto,
  draft: FactDraft,
  tipFor: (requiredFieldName: string, layoutName: string) => string,
): Map<string, FieldWaiting> {
  const waiting = new Map<string, FieldWaiting>()
  for (const entry of dormant(type, asFactLike(draft))) {
    if (!entry.layout.requires) continue
    const previous = waiting.get(entry.layout.requires)
    const tip = tipFor(entry.requiredFieldName, entry.layout.name)
    waiting.set(entry.layout.requires, { count: (previous?.count ?? 0) + 1, tip: previous ? `${previous.tip}, ${tip}` : tip })
  }
  return waiting
}
