import {
  buildOcclusionUnits,
  occlusionLabelOf,
  type OcclusionDocument,
  type OcclusionMask,
  type OcclusionUnit,
} from "../../facts/occlusion"

export interface CardEntry {
  key: string
  // Presentation only. Never part of the key.
  number: number
  ids: string[]
  label: string
  grouped: boolean
  group?: string
}

function entryOf(unit: OcclusionUnit, number: number): CardEntry {
  const group = unit.members[0].group
  return {
    key: unit.key,
    number,
    ids: unit.members.map((mask) => mask.id),
    label: occlusionLabelOf(unit),
    grouped: unit.members.length > 1 || Boolean(group),
    ...(group ? { group } : {}),
  }
}

// Built by the same function the generator uses. The two always agree.
export function cardList(document: OcclusionDocument): CardEntry[] {
  return buildOcclusionUnits(document).units.map((unit, index) => entryOf(unit, index + 1))
}

export function cardOf(cards: readonly CardEntry[], maskId: string): CardEntry | undefined {
  return cards.find((card) => card.ids.includes(maskId))
}

// A mask no card claims stands for itself.
export function expandToCards(document: OcclusionDocument, ids: readonly string[]): string[] {
  const wanted = new Set(ids)
  const out: string[] = []
  for (const card of cardList(document)) {
    if (card.ids.some((id) => wanted.has(id))) out.push(...card.ids)
  }
  for (const mask of unclaimed(document)) {
    if (wanted.has(mask.id)) out.push(mask.id)
  }
  return out
}

export function cardCountOf(document: OcclusionDocument, ids: readonly string[]): number {
  const wanted = new Set(ids)
  const cards = cardList(document).filter((card) => card.ids.some((id) => wanted.has(id))).length
  return cards + unclaimed(document).filter((mask) => wanted.has(mask.id)).length
}

export function isExactlyOneGroup(document: OcclusionDocument, ids: readonly string[]): boolean {
  if (ids.length < 1) return false
  const cards = cardList(document).filter((card) => card.ids.some((id) => ids.includes(id)))
  return cards.length === 1 && cards[0].grouped && cards[0].ids.length === ids.length
}

// Dropped for a key clash. They stay editable so they can be removed.
function unclaimed(document: OcclusionDocument): OcclusionMask[] {
  const claimed = new Set(cardList(document).flatMap((card) => card.ids))
  return document.masks.filter((mask) => !claimed.has(mask.id)).sort((a, b) => a.order - b.order)
}

export function drawOrder(document: OcclusionDocument): OcclusionMask[] {
  const byId = new Map(document.masks.map((mask) => [mask.id, mask]))
  const out: OcclusionMask[] = []
  for (const card of cardList(document)) {
    for (const id of card.ids) {
      const mask = byId.get(id)
      if (mask) out.push(mask)
    }
  }
  return [...out, ...unclaimed(document)]
}

export function normalizeOrder(document: OcclusionDocument): OcclusionDocument {
  const byId = new Map(document.masks.map((mask) => [mask.id, mask]))
  const masks = drawOrder(document).map((mask, index) => ({ ...mask, order: index }))
  const unchanged = masks.every((mask) => byId.get(mask.id)?.order === mask.order)
  return unchanged ? document : { ...document, masks }
}
