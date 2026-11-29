import type { OcclusionDocument, OcclusionMask } from "../../facts/occlusion"
import { cardList } from "./cards"

function reorder(document: OcclusionDocument, sequence: readonly (readonly string[])[]): OcclusionDocument {
  const byId = new Map(document.masks.map((mask) => [mask.id, mask]))
  const masks: OcclusionMask[] = []
  for (const ids of sequence) {
    for (const id of ids) {
      const mask = byId.get(id)
      if (mask) masks.push({ ...mask, order: masks.length })
    }
  }
  if (masks.length !== document.masks.length) return document

  const same = masks.every((mask) => byId.get(mask.id)?.order === mask.order)
  return same ? document : { ...document, masks }
}

function sequenceOf(document: OcclusionDocument): string[][] {
  return cardList(document).map((card) => card.ids)
}

function swapping(document: OcclusionDocument, ids: readonly string[], direction: -1 | 1): OcclusionDocument {
  const wanted = new Set(ids)
  const sequence = sequenceOf(document)
  const picked = sequence.map((card) => card.some((id) => wanted.has(id)))
  const indexes = sequence.map((_, i) => i)
  // Walk away from the target edge so a selected run slides together.
  if (direction === 1) indexes.reverse()

  for (const i of indexes) {
    const j = i + direction
    if (!picked[i] || j < 0 || j >= sequence.length || picked[j]) continue
    ;[sequence[i], sequence[j]] = [sequence[j], sequence[i]]
    ;[picked[i], picked[j]] = [picked[j], picked[i]]
  }
  return reorder(document, sequence)
}

export function moveEarlier(document: OcclusionDocument, ids: readonly string[]): OcclusionDocument {
  return swapping(document, ids, -1)
}

export function moveLater(document: OcclusionDocument, ids: readonly string[]): OcclusionDocument {
  return swapping(document, ids, 1)
}

// Index counts from 0.
export function moveCardTo(document: OcclusionDocument, id: string, index: number): OcclusionDocument {
  const sequence = sequenceOf(document)
  const from = sequence.findIndex((card) => card.includes(id))
  if (from < 0) return document

  const [card] = sequence.splice(from, 1)
  sequence.splice(Math.min(Math.max(index, 0), sequence.length), 0, card)
  return reorder(document, sequence)
}
