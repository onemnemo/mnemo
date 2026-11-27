import type { CardTypeDto } from "@/api/types"
import type { TranslateFn } from "@/i18n/types"

// The names the app ships card types, fields, cards and hints with. They are stored in English, so
// a built-in type is shown in the app language by its stable id. A name the user changed no longer
// matches the shipped English, and is shown as typed.

const TYPE_NAMES: Readonly<Record<string, { name: string; key: string }>> = {
  basic: { name: "Basic", key: "BuiltInTypeBasic" },
  "basic-reverse": { name: "Basic and reverse", key: "BuiltInTypeBasicReverse" },
  vocabulary: { name: "Vocabulary", key: "BuiltInTypeVocabulary" },
  cloze: { name: "Cloze", key: "CardTypeCloze" },
  occlusion: { name: "Image occlusion", key: "CardTypeOcclusion" },
}

const FIELD_NAMES: Readonly<Record<string, string>> = {
  Front: "BuiltInFieldFront",
  Back: "BuiltInFieldBack",
  Word: "BuiltInFieldWord",
  Meaning: "BuiltInFieldMeaning",
  Example: "BuiltInFieldExample",
  Text: "BuiltInFieldText",
  Extra: "BuiltInFieldExtra",
  Image: "BuiltInFieldImage",
  Masks: "BuiltInFieldMasks",
}

const LAYOUT_NAMES: Readonly<Record<string, string>> = {
  Recognition: "BuiltInLayoutRecognition",
  Recall: "BuiltInLayoutRecall",
  Production: "BuiltInLayoutProduction",
  "In context": "BuiltInLayoutInContext",
}

/** The Extra hint is listed twice because older profiles store the earlier wording. */
const HINTS: Readonly<Record<string, string>> = {
  "The question": "BuiltInHintQuestion",
  "The answer": "BuiltInHintAnswer",
  "Shown with every answer": "BuiltInHintShownWithAnswer",
  "A sentence using it, optional": "BuiltInHintExample",
  "Shown on every card from this fact": "BuiltInHintExtra",
  "Shown on every card made from this material": "BuiltInHintExtra",
  "Shown on every card made from this entry": "BuiltInHintExtra",
}

const NS = "Flashcards"

/** What the card type editor needs to know to tell a shipped type from one the user made. */
export interface DraftOwner {
  serverId: string | null
  name: string
  isBuiltIn: boolean
}

function shipped(owner: DraftOwner): boolean {
  return owner.isBuiltIn && owner.serverId !== null && owner.serverId in TYPE_NAMES
}

/** A field name for display in the editor. The draft keeps the stored name. */
export function draftFieldName(t: TranslateFn, owner: DraftOwner, name: string): string {
  const key = shipped(owner) ? FIELD_NAMES[name] : undefined
  return key ? t(NS, key) : name
}

export function draftFieldHint(t: TranslateFn, owner: DraftOwner, hint: string): string {
  const key = shipped(owner) ? HINTS[hint] : undefined
  return key ? t(NS, key) : hint
}

export function draftLayoutName(t: TranslateFn, owner: DraftOwner, name: string): string {
  const key = shipped(owner) ? LAYOUT_NAMES[name] : undefined
  return key ? t(NS, key) : name
}

/** The type name in the app language when the id is a built-in and the name is still the shipped one. */
export function cardTypeName(t: TranslateFn, id: string | null | undefined, name: string, isBuiltIn = true): string {
  const known = id && isBuiltIn ? TYPE_NAMES[id] : undefined
  return known && known.name === name ? t(NS, known.key) : name
}

/**
 * Maps a stored field or layout name to the name shown for it, for text built from names the
 * logic copy holds. A name the type does not have is returned as it is.
 */
export function displayNames(t: TranslateFn, type: CardTypeDto): { field: (name: string) => string; layout: (name: string) => string } {
  const shown = localizeCardType(t, type)
  const pick = (stored: readonly { name: string }[], display: readonly { name: string }[], name: string) => {
    const index = stored.findIndex((entry) => entry.name === name)
    return index >= 0 ? display[index].name : name
  }
  return {
    field: (name) => pick(type.fields, shown.fields, name),
    layout: (name) => pick(type.layouts, shown.layouts, name),
  }
}

type Field = CardTypeDto["fields"][number]
type Layout = CardTypeDto["layouts"][number]

/**
 * A copy of the type for display. Field and layout names stay in the logic copy, because the
 * layouts refer to fields by their stored names.
 */
export function localizeCardType(t: TranslateFn, type: CardTypeDto): CardTypeDto {
  if (!type.isBuiltIn || !(type.id in TYPE_NAMES)) return type
  const field = (entry: Field): Field => {
    const key = FIELD_NAMES[entry.name]
    const hintKey = entry.hint ? HINTS[entry.hint] : undefined
    return { ...entry, name: key ? t(NS, key) : entry.name, hint: hintKey ? t(NS, hintKey) : entry.hint }
  }
  const layout = (entry: Layout): Layout => {
    const key = LAYOUT_NAMES[entry.name]
    return key ? { ...entry, name: t(NS, key) } : entry
  }
  return {
    ...type,
    name: cardTypeName(t, type.id, type.name, type.isBuiltIn),
    fields: type.fields.map(field),
    layouts: type.layouts.map(layout),
  }
}
