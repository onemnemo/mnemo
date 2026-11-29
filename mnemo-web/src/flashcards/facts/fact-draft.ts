import type { CardTypeDto, FactDto, SaveFactDto } from "@/api/types"

import { draftFromStored, type DraftAttachment } from "../editor/draft"
import { OCCLUSION_GENERATOR, generate, type FactLike, type GeneratedCard } from "./generation"
import { OCCLUSION_IMAGE_FIELD, OCCLUSION_MASKS_FIELD, occlusionFieldTooLong, parseOcclusion } from "./occlusion"

export interface FactDraft {
  deckId: string
  typeId: string
  values: Record<string, string>
  media: Record<string, DraftAttachment[]>
  tags: string[]
}

const PLACEHOLDER_SIDE = "front" as const

export function emptyDraft(deckId: string, typeId: string): FactDraft {
  return { deckId, typeId, values: {}, media: {}, tags: [] }
}

export function draftFromFact(fact: FactDto): FactDraft {
  const media: Record<string, DraftAttachment[]> = {}
  for (const field of fact.media) {
    media[field.fieldId] = field.attachments.map(draftFromStored)
  }

  return {
    deckId: fact.deckId,
    typeId: fact.typeId,
    values: { ...fact.values },
    media,
    tags: [...fact.tags],
  }
}

// Keeps the named deck while no decks are loaded yet.
export function resolveDraftDeck(deckId: string, deckIds: readonly string[], cardDeckId: string): string {
  return deckIds.length === 0 || deckIds.includes(deckId) ? deckId : cardDeckId
}

// The generator reads attachments this edit has not saved yet.
export function asFactLike(draft: FactDraft): FactLike<DraftAttachment> {
  return { values: draft.values, media: draft.media }
}

function fieldKey(name: string): string {
  return name.trim().toLowerCase()
}

// The occlusion editor fills these fields. Never copy them from another type.
function isOcclusionOwned(type: CardTypeDto, fieldId: string): boolean {
  return type.generator === OCCLUSION_GENERATOR && (fieldId === OCCLUSION_IMAGE_FIELD || fieldId === OCCLUSION_MASKS_FIELD)
}

export function retypeDraft(draft: FactDraft, from: CardTypeDto | undefined, to: CardTypeDto): FactDraft {
  if (!from || from.id === to.id) return { ...draft, typeId: to.id }

  const sources = from.fields.filter((field) => !isOcclusionOwned(from, field.id))
  const targets = to.fields.filter((field) => !isOcclusionOwned(to, field.id))
  const byName = new Map(targets.map((field) => [fieldKey(field.name), field.id]))
  const taken = new Set<string>()
  const moves: [string, string][] = []

  for (const field of sources) {
    const target = byName.get(fieldKey(field.name))
    if (target === undefined || taken.has(target)) continue
    taken.add(target)
    moves.push([field.id, target])
  }

  const free = targets.filter((field) => !taken.has(field.id))
  for (const field of sources) {
    if (moves.some(([id]) => id === field.id)) continue
    const target = free.shift()
    if (!target) break
    moves.push([field.id, target.id])
  }

  const toOcclusion = to.generator === OCCLUSION_GENERATOR
  const values: Record<string, string> = {}
  const media: Record<string, DraftAttachment[]> = {}
  for (const [before, after] of moves) {
    const value = draft.values[before]
    if (value) values[after] = value
    const attachments = draft.media[before]
    if (!toOcclusion && attachments && attachments.length > 0) media[after] = attachments
  }

  if (toOcclusion) {
    const picture = from.fields.map((field) => draft.media[field.id]?.[0]).find((attachment) => attachment !== undefined)
    if (picture) media[OCCLUSION_IMAGE_FIELD] = [picture]
  }

  return { ...draft, typeId: to.id, values, media }
}

export interface OcclusionStash {
  typeId: string
  masks: string | undefined
  image: DraftAttachment[] | undefined
}

export function stashOcclusion(draft: FactDraft): OcclusionStash {
  return { typeId: draft.typeId, masks: draft.values[OCCLUSION_MASKS_FIELD], image: draft.media[OCCLUSION_IMAGE_FIELD] }
}

export function restoreOcclusion(draft: FactDraft, stash: OcclusionStash): FactDraft {
  const values = { ...draft.values }
  if (stash.masks) values[OCCLUSION_MASKS_FIELD] = stash.masks
  const media = { ...draft.media }
  if (stash.image) media[OCCLUSION_IMAGE_FIELD] = stash.image
  return { ...draft, values, media }
}

export function droppedCards(
  before: { type: CardTypeDto; draft: FactDraft },
  after: { type: CardTypeDto; draft: FactDraft },
): GeneratedCard<DraftAttachment>[] {
  const kept = new Set(generate(after.type, asFactLike(after.draft)).map((card) => card.key))
  return generate(before.type, asFactLike(before.draft)).filter((card) => !kept.has(card.key))
}

export function droppedCardCount(
  before: { type: CardTypeDto; draft: FactDraft },
  after: { type: CardTypeDto; draft: FactDraft },
): number {
  return droppedCards(before, after).length
}

export interface CardLoss {
  removed: GeneratedCard<DraftAttachment>[]
  kept: number
}

export function cardLoss(
  loaded: FactDto | undefined,
  types: readonly CardTypeDto[],
  type: CardTypeDto | undefined,
  draft: FactDraft,
): CardLoss {
  const previous = loaded ? types.find((candidate) => candidate.id === loaded.typeId) : undefined
  if (!loaded || !previous || !type) return { removed: [], kept: 0 }
  const before = { type: previous, draft: draftFromFact(loaded) }
  const removed = droppedCards(before, { type, draft })
  return { removed, kept: generate(previous, asFactLike(before.draft)).length - removed.length }
}

function hasSomething(text: string, attachments: DraftAttachment[]): boolean {
  return text.trim().length > 0 || attachments.length > 0
}

// The server refuses material with no cards.
export function canSaveFact(type: CardTypeDto | undefined, draft: FactDraft): boolean {
  if (!type || !draft.deckId) return false
  // The labels and the text around the masks are optional.
  if (type.generator === OCCLUSION_GENERATOR) {
    return !occlusionFieldTooLong(draft.values[OCCLUSION_MASKS_FIELD]) && generate(type, asFactLike(draft)).length > 0
  }
  return generate(type, asFactLike(draft)).some(
    (card) => hasSomething(card.front, card.frontMedia) && hasSomething(card.back, card.backMedia),
  )
}

export function toSaveFact(id: string | null, draft: FactDraft): SaveFactDto {
  return {
    id,
    deckId: draft.deckId,
    typeId: draft.typeId,
    values: draft.values,
    media: Object.entries(draft.media)
      .filter(([, attachments]) => attachments.length > 0)
      .map(([fieldId, attachments]) => ({
        fieldId,
        attachments: attachments.map((attachment) => ({
          id: attachment.id,
          assetId: attachment.assetId,
          side: PLACEHOLDER_SIDE,
          displayName: attachment.displayName,
          caption: attachment.caption,
        })),
      })),
    tags: draft.tags,
  }
}

export interface FactDraftSnapshot {
  values: string
  media: string
  tags: string
}

export function snapshotFactDraft(draft: FactDraft): FactDraftSnapshot {
  const values = Object.entries(draft.values)
    .filter(([fieldId, value]) => value.length > 0 && !(fieldId === OCCLUSION_MASKS_FIELD && parseOcclusion(value).masks.length === 0))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const media = Object.entries(draft.media)
    .map(([fieldId, attachments]) => [fieldId, attachments.map((attachment) => attachment.key)] as const)
    .filter(([, keys]) => keys.length > 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  return {
    values: JSON.stringify(values),
    media: JSON.stringify(media),
    tags: JSON.stringify(draft.tags),
  }
}

export function factDraftIsDirty(baseline: FactDraftSnapshot, current: FactDraftSnapshot): boolean {
  return (
    baseline.values !== current.values || baseline.media !== current.media || baseline.tags !== current.tags
  )
}
