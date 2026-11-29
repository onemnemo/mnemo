import type { CardTypeDto, CardTypeLayoutDto, CardTypeSummaryDto, SaveCardTypeDto } from "@/api/types"

export interface CardTypeFieldDraft {
  id: string
  name: string
  hint: string
  // Lags the name while a rename is typed. An empty name then keeps its markers.
  markerName: string
}

export interface CardTypeLayoutDraft {
  id: string
  name: string
  front: string
  back: string
  requires: string | null
}

export interface CardTypeDraft {
  // Stays the same after save gives the type its id.
  key: string
  serverId: string | null
  name: string
  isBuiltIn: boolean
  generator: string | null
  generateFrom: string | null
  fields: CardTypeFieldDraft[]
  sortFieldId: string
  layouts: CardTypeLayoutDraft[]
  factCount: number
  dirty: boolean
}

export type CardTypeProblem =
  | "CardTypesErrorName"
  | "CardTypesErrorFields"
  | "CardTypesErrorFieldName"
  | "CardTypesErrorCards"
  | "CardTypesErrorCardSides"

function localId(): string {
  return crypto.randomUUID().replace(/-/g, "")
}

export function draftFromSummary(summary: CardTypeSummaryDto): CardTypeDraft {
  const type = summary.type
  return {
    key: type.id,
    serverId: type.id,
    name: type.name,
    isBuiltIn: type.isBuiltIn,
    generator: type.generator,
    generateFrom: type.generateFrom,
    fields: type.fields.map((field) => ({
      id: field.id,
      name: field.name,
      hint: field.hint ?? "",
      markerName: field.name,
    })),
    sortFieldId: type.sortFieldId,
    layouts: type.layouts.map((layout) => ({
      id: layout.id,
      name: layout.name,
      front: layout.front,
      back: layout.back,
      requires: layout.requires,
    })),
    factCount: summary.factCount,
    dirty: false,
  }
}

/** A starting type with two fields and one card. */
export function newDraft(name: string, frontName: string, backName: string, cardName: string): CardTypeDraft {
  const front: CardTypeFieldDraft = { id: localId(), name: frontName, hint: "", markerName: frontName }
  const back: CardTypeFieldDraft = { id: localId(), name: backName, hint: "", markerName: backName }
  return {
    key: `new:${localId()}`,
    serverId: null,
    name,
    isBuiltIn: false,
    generator: null,
    generateFrom: null,
    fields: [front, back],
    sortFieldId: front.id,
    layouts: [
      {
        id: localId(),
        name: cardName,
        front: marker(frontName),
        back: marker(backName),
        requires: null,
      },
    ],
    factCount: 0,
    dirty: true,
  }
}

export function marker(fieldName: string): string {
  return `{{${fieldName.trim()}}}`
}

export function addField(draft: CardTypeDraft, name: string): CardTypeDraft {
  return {
    ...draft,
    fields: [...draft.fields, { id: localId(), name, hint: "", markerName: name }],
    dirty: true,
  }
}

export function patchField(draft: CardTypeDraft, fieldId: string, patch: Partial<CardTypeFieldDraft>): CardTypeDraft {
  const before = draft.fields.find((field) => field.id === fieldId)
  const after = patch.name?.trim() ?? ""
  const rename = before && after.length > 0 && after !== before.markerName ? before.markerName : null

  return {
    ...draft,
    fields: draft.fields.map((field) =>
      field.id === fieldId
        ? { ...field, ...patch, markerName: rename === null ? field.markerName : after }
        : field,
    ),
    layouts:
      rename === null
        ? draft.layouts
        : draft.layouts.map((layout) => ({
            ...layout,
            front: rewriteMarker(layout.front, rename, after),
            back: rewriteMarker(layout.back, rename, after),
          })),
    dirty: true,
  }
}

function rewriteMarker(template: string, from: string, to: string): string {
  return template.replace(/\{\{([^{}]+)\}\}/g, (whole, name: string) =>
    name.trim() === from ? marker(to) : whole,
  )
}

// Templates keep their markers. The markers then render as nothing.
export function removeField(draft: CardTypeDraft, fieldId: string): CardTypeDraft {
  const fields = draft.fields.filter((field) => field.id !== fieldId)
  if (fields.length === draft.fields.length) return draft
  return {
    ...draft,
    fields,
    sortFieldId: fields[0]?.id ?? "",
    layouts: draft.layouts.map((layout) =>
      layout.requires === fieldId ? { ...layout, requires: null } : layout,
    ),
    dirty: true,
  }
}

// The first field is the sort field.
export function moveField(draft: CardTypeDraft, fieldId: string, delta: number): CardTypeDraft {
  const from = draft.fields.findIndex((field) => field.id === fieldId)
  const to = from + delta
  if (from < 0 || to < 0 || to >= draft.fields.length) return draft

  const fields = [...draft.fields]
  const [moved] = fields.splice(from, 1)
  fields.splice(to, 0, moved)
  return { ...draft, fields, sortFieldId: fields[0].id, dirty: true }
}

export function addLayout(draft: CardTypeDraft, name: string): CardTypeDraft {
  return {
    ...draft,
    layouts: [...draft.layouts, { id: localId(), name, front: "", back: "", requires: null }],
    dirty: true,
  }
}

export function patchLayout(
  draft: CardTypeDraft,
  layoutId: string,
  patch: Partial<CardTypeLayoutDraft>,
): CardTypeDraft {
  return {
    ...draft,
    layouts: draft.layouts.map((layout) => (layout.id === layoutId ? { ...layout, ...patch } : layout)),
    dirty: true,
  }
}

export function removeLayout(draft: CardTypeDraft, layoutId: string): CardTypeDraft {
  return {
    ...draft,
    layouts: draft.layouts.filter((layout) => layout.id !== layoutId),
    dirty: true,
  }
}

export function removedLayouts(stored: CardTypeDto, draft: CardTypeDraft): CardTypeLayoutDto[] {
  if (draft.generator) return []

  const kept = new Set(draft.layouts.map((layout) => layout.id))
  return stored.layouts.filter((layout) => !kept.has(layout.id))
}

export function requiredFieldChanges(stored: CardTypeDto, draft: CardTypeDraft): CardTypeLayoutDto[] {
  if (draft.generator) return []

  const edited = new Map(draft.layouts.map((layout) => [layout.id, layout]))
  return stored.layouts.filter((layout) => {
    const after = edited.get(layout.id)
    if (!after || after.requires === layout.requires) return false
    return after.requires !== null
  })
}

export function problems(draft: CardTypeDraft): CardTypeProblem[] {
  const found: CardTypeProblem[] = []
  if (draft.name.trim().length === 0) found.push("CardTypesErrorName")
  if (draft.fields.length === 0) found.push("CardTypesErrorFields")

  const names = new Set<string>()
  let badName = false
  for (const field of draft.fields) {
    const name = field.name.trim().toLowerCase()
    // A duplicate name makes a field unreachable in templates.
    if (name.length === 0 || names.has(name)) badName = true
    names.add(name)
  }
  if (badName) found.push("CardTypesErrorFieldName")

  if (draft.generator) return found

  if (draft.layouts.length === 0) found.push("CardTypesErrorCards")
  if (draft.layouts.some((layout) => layout.front.trim().length === 0 || layout.back.trim().length === 0))
    found.push("CardTypesErrorCardSides")

  return found
}

export function isDirty(drafts: readonly CardTypeDraft[]): boolean {
  return drafts.some((draft) => draft.dirty)
}

export function canSave(drafts: readonly CardTypeDraft[]): boolean {
  return isDirty(drafts) && drafts.every((draft) => problems(draft).length === 0)
}

export function toSaveDto(draft: CardTypeDraft): SaveCardTypeDto {
  return {
    id: draft.serverId,
    name: draft.name.trim(),
    fields: draft.fields.map((field) => ({
      id: field.id,
      name: field.name.trim(),
      hint: field.hint.trim().length > 0 ? field.hint.trim() : null,
    })),
    // The first field names the material in the trash.
    sortFieldId: draft.fields[0]?.id ?? draft.sortFieldId,
    layouts: draft.generator
      ? []
      : draft.layouts.map((layout) => ({
          id: layout.id,
          name: layout.name.trim(),
          front: layout.front,
          back: layout.back,
          requires: layout.requires,
        })),
  }
}

export function uniqueName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((name) => name.trim().toLowerCase()))
  if (!lower.has(base.toLowerCase())) return base

  let suffix = 2
  while (lower.has(`${base} ${suffix}`.toLowerCase())) suffix++
  return `${base} ${suffix}`
}
