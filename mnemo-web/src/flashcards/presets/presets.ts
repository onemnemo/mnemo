import type { AutoReveal, LeechAction, PresetDto, SavePresetDto } from "@/api/types"

// Mirrors PresetEndpoints so the two agree.
export const MIN_RETENTION_PCT = 80
export const MAX_RETENTION_PCT = 97
export const MAX_NEW_PER_DAY = 999
export const MAX_REVIEWS_PER_DAY = 9999
export const MAX_LEARNING_STEPS = 5
export const MAX_LEECH_LAPSES = 999

// A year in minutes. Matches the server cap.
export const MAX_STEP_MINUTES = 525_600

// The seeded preset's id. The server refuses to delete it.
export const STANDARD_PRESET_ID = "preset-standard"

export interface PresetDraft {
  // Equals the server id once persisted.
  key: string
  serverId: string | null
  name: string
  newPerDay: number
  maxReviewsPerDay: number
  // A fraction as on the wire. The slider uses whole percent.
  desiredRetention: number
  learningSteps: number[]
  shuffleOrder: boolean
  buryRelated: boolean
  autoReveal: AutoReveal
  leechThreshold: number
  leechAction: LeechAction
  deckCount: number
  isStandard: boolean
  dirty: boolean
}

const STANDARD_VALUES = {
  newPerDay: 20,
  maxReviewsPerDay: 200,
  desiredRetention: 0.9,
  learningSteps: [1, 10],
  shuffleOrder: false,
  buryRelated: true,
  autoReveal: "off",
  leechThreshold: 8,
  leechAction: "tag",
} as const

export function draftFromPreset(preset: PresetDto): PresetDraft {
  return {
    key: preset.id,
    serverId: preset.id,
    name: preset.name,
    newPerDay: preset.newPerDay,
    maxReviewsPerDay: preset.maxReviewsPerDay,
    desiredRetention: preset.desiredRetention,
    learningSteps: preset.learningSteps,
    shuffleOrder: preset.shuffleOrder,
    buryRelated: preset.buryRelated,
    autoReveal: preset.autoReveal,
    leechThreshold: preset.leechThreshold,
    leechAction: preset.leechAction,
    deckCount: preset.deckCount,
    isStandard: preset.isStandard,
    dirty: false,
  }
}

// Dirty from birth. Save picks it up.
export function newDraft(key: string, name: string): PresetDraft {
  return {
    key,
    serverId: null,
    name,
    ...STANDARD_VALUES,
    learningSteps: [...STANDARD_VALUES.learningSteps],
    deckCount: 0,
    isStandard: false,
    dirty: true,
  }
}

export function restoreDefaults(draft: PresetDraft): PresetDraft {
  return {
    ...draft,
    ...STANDARD_VALUES,
    learningSteps: [...STANDARD_VALUES.learningSteps],
    dirty: true,
  }
}

export function toSaveDto(draft: PresetDraft): SavePresetDto {
  return {
    name: draft.name,
    newPerDay: draft.newPerDay,
    maxReviewsPerDay: draft.maxReviewsPerDay,
    desiredRetention: draft.desiredRetention,
    learningSteps: draft.learningSteps,
    shuffleOrder: draft.shuffleOrder,
    buryRelated: draft.buryRelated,
    autoReveal: draft.autoReveal,
    leechThreshold: draft.leechThreshold,
    leechAction: draft.leechAction,
  }
}

export function formatSteps(steps: number[]): string {
  return steps.map((minutes) => `${minutes}m`).join(" ")
}

const STEP_SEPARATOR = /[\s,·]+/
const STEP_TOKEN = /^(\d+)m?$/i

// Null turns the box red and locks Save.
export function parseSteps(text: string): number[] | null {
  const tokens = text.trim().split(STEP_SEPARATOR).filter(Boolean)
  if (tokens.length < 1 || tokens.length > MAX_LEARNING_STEPS) return null

  const steps: number[] = []
  for (const token of tokens) {
    const match = STEP_TOKEN.exec(token)
    if (!match?.[1]) return null
    const minutes = Number(match[1])
    // Capped as well as floored. A huge step would park a card centuries out silently.
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > MAX_STEP_MINUTES) return null
    steps.push(minutes)
  }
  return steps
}

export function uniqueName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((name) => name.toLowerCase()))
  if (!lower.has(base.toLowerCase())) return base

  let suffix = 2
  while (lower.has(`${base} ${suffix}`.toLowerCase())) suffix++
  return `${base} ${suffix}`
}

export function isDirty({
  drafts,
  deckId,
  assignedKey,
  originalPresetId,
}: {
  drafts: readonly PresetDraft[]
  deckId: string | null
  assignedKey: string | null
  originalPresetId: string | null
}): boolean {
  if (drafts.some((draft) => draft.dirty)) return true
  return deckId !== null && assignedKey !== null && assignedKey !== originalPresetId
}

export function canSave({
  drafts,
  stepsValid,
  deckId,
  assignedKey,
  originalPresetId,
}: {
  drafts: readonly PresetDraft[]
  stepsValid: boolean
  deckId: string | null
  assignedKey: string | null
  originalPresetId: string | null
}): boolean {
  return stepsValid && isDirty({ drafts, deckId, assignedKey, originalPresetId })
}

export function retentionPercent(fraction: number): number {
  return Math.round(fraction * 100)
}

// Steps arrive as a new array each keystroke. Compare by value.
export function differs(current: unknown, next: unknown): boolean {
  if (Array.isArray(current) && Array.isArray(next)) {
    return current.length !== next.length || current.some((value, i) => value !== next[i])
  }
  return current !== next
}
