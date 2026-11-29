import type { CardAttachmentDto, CardTypeDto, CardTypeLayoutDto } from "@/api/types"

import {
  OCCLUSION_FRONT_FIELD,
  OCCLUSION_IMAGE_FIELD,
  OCCLUSION_MASKS_FIELD,
  buildOcclusionUnits,
  occlusionLabelOf,
  parseOcclusion,
} from "./occlusion"

// Must match Mnemo.Infrastructure's generation.

export const CLOZE_PLACEHOLDER = "[…]"

export const CLOZE_GENERATOR = "cloze"
export const OCCLUSION_GENERATOR = "occlusion"

// Must match FlashcardGeneration.ClozeBody.
const CLOZE_BODY = String.raw`(?:(?!\r?\n\r?\n|\{\{c\d+::)[\s\S])+?`

const CLOZE_PATTERN = new RegExp(String.raw`\{\{c(\d+)::(${CLOZE_BODY})(?:::(${CLOZE_BODY}))?\}\}`, "g")
const FIELD_PATTERN = /\{\{([^{}]+)\}\}/g
const BLANK_RUN_PATTERN = /\n{3,}/g

export interface FactLike<TMedia = CardAttachmentDto> {
  values: Record<string, string>
  media: Record<string, TMedia[]>
}

export interface GeneratedCard<TMedia = CardAttachmentDto> {
  key: string
  layoutName: string | null
  front: string
  back: string
  label?: string
  frontMedia: TMedia[]
  backMedia: TMedia[]
}

export interface DormantLayout {
  layout: CardTypeLayoutDto
  requiredFieldName: string
}

function value<TMedia>(fact: FactLike<TMedia>, fieldId: string): string {
  return fact.values[fieldId] ?? ""
}

function mediaOn<TMedia>(fact: FactLike<TMedia>, fieldId: string): TMedia[] {
  return fact.media[fieldId] ?? []
}

function effectiveGenerateFrom(type: CardTypeDto): string {
  return type.generateFrom ? type.generateFrom : type.sortFieldId
}

export function clozeOrdinals(text: string | null | undefined): number[] {
  if (!text) return []

  const found = new Set<number>()
  // A number too large to be one is ignored. It came from typed text.
  for (const match of text.matchAll(CLOZE_PATTERN)) {
    const ordinal = Number.parseInt(match[1], 10)
    if (Number.isSafeInteger(ordinal)) found.add(ordinal)
  }

  return [...found].sort((a, b) => a - b)
}

export function maskCloze(text: string | null | undefined, ordinal: number, reveal: boolean): string {
  if (!text) return ""

  return text.replace(CLOZE_PATTERN, (_full, digits: string, answer: string, hint?: string) => {
    const n = Number.parseInt(digits, 10)
    if (n !== ordinal || reveal) return answer
    return hint === undefined ? CLOZE_PLACEHOLDER : `[${hint}]`
  })
}

export function fieldsUsed(template: string | null | undefined): string[] {
  if (!template) return []
  return [...template.matchAll(FIELD_PATTERN)].map((match) => match[1].trim())
}

function fieldIdsByName(type: CardTypeDto): Map<string, string> {
  // A duplicate name takes the later field. A template reads top to bottom.
  const byName = new Map<string, string>()
  for (const field of type.fields) byName.set(field.name.trim().toLowerCase(), field.id)
  return byName
}

export function renderSide<TMedia>(
  template: string | null | undefined,
  type: CardTypeDto,
  fact: FactLike<TMedia>,
): string {
  if (!template) return ""

  const byName = fieldIdsByName(type)
  const substituted = template.replace(FIELD_PATTERN, (_full, name: string) => {
    const id = byName.get(name.trim().toLowerCase())
    return id === undefined ? "" : value(fact, id).trim()
  })

  return substituted.replace(BLANK_RUN_PATTERN, "\n\n").trim()
}

export function clozeKey(ordinal: number): string {
  return `c${ordinal}`
}

export function clozeOrdinalFromKey(key: string | null | undefined): number | null {
  if (!key || key.length < 2 || key[0] !== "c") return null
  if (!/^\d+$/.test(key.slice(1))) return null
  return Number.parseInt(key.slice(1), 10)
}

function filled<TMedia>(fact: FactLike<TMedia>, fieldId: string | null): boolean {
  return !fieldId || value(fact, fieldId).trim().length > 0
}

function joinParagraphs(parts: string[]): string {
  return parts.filter((part) => part.length > 0).join("\n\n")
}

function mediaFor<TMedia>(template: string, type: CardTypeDto, fact: FactLike<TMedia>): TMedia[] {
  if (Object.keys(fact.media).length === 0) return []

  const byName = fieldIdsByName(type)
  return fieldsUsed(template).flatMap((name) => {
    const id = byName.get(name.toLowerCase())
    return id === undefined ? [] : mediaOn(fact, id)
  })
}

function generateCloze<TMedia>(type: CardTypeDto, fact: FactLike<TMedia>, source: string): GeneratedCard<TMedia>[] {
  const text = value(fact, source)
  const extra = type.fields.find((field) => field.id !== source)
  const tail = extra ? value(fact, extra.id).trim() : ""
  const extraMedia = extra ? mediaOn(fact, extra.id) : []

  return clozeOrdinals(text).map((ordinal) => ({
    key: clozeKey(ordinal),
    layoutName: null,
    front: maskCloze(text, ordinal, false),
    back: joinParagraphs([maskCloze(text, ordinal, true), tail]),
    frontMedia: mediaOn(fact, source),
    backMedia: extraMedia,
  }))
}

// Fields are read by fixed id. An edited type makes no cards rather than throwing.
function generateOcclusion<TMedia>(fact: FactLike<TMedia>): GeneratedCard<TMedia>[] {
  const image = mediaOn(fact, OCCLUSION_IMAGE_FIELD)[0]
  if (image === undefined) return []

  const front = value(fact, OCCLUSION_FRONT_FIELD).trim()
  return buildOcclusionUnits(parseOcclusion(value(fact, OCCLUSION_MASKS_FIELD))).units.map((unit) => {
    const label = occlusionLabelOf(unit)
    return {
      key: unit.key,
      layoutName: null,
      front,
      back: label,
      label,
      frontMedia: [image],
      backMedia: [],
    }
  })
}

export function generate<TMedia>(type: CardTypeDto, fact: FactLike<TMedia>): GeneratedCard<TMedia>[] {
  const source = effectiveGenerateFrom(type)

  if (type.generator === CLOZE_GENERATOR) return generateCloze(type, fact, source)
  if (type.generator === OCCLUSION_GENERATOR) return generateOcclusion(fact)

  return type.layouts
    .filter((layout) => filled(fact, layout.requires))
    .map((layout) => ({
      key: layout.id,
      layoutName: layout.name,
      front: renderSide(layout.front, type, fact),
      back: renderSide(layout.back, type, fact),
      frontMedia: mediaFor(layout.front, type, fact),
      backMedia: mediaFor(layout.back, type, fact),
    }))
}

export function dormant<TMedia>(type: CardTypeDto, fact: FactLike<TMedia>): DormantLayout[] {
  if (type.generator) return []

  return type.layouts
    .filter((layout) => !filled(fact, layout.requires))
    .map((layout) => ({
      layout,
      requiredFieldName: type.fields.find((field) => field.id === layout.requires)?.name ?? "",
    }))
}
