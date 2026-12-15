// Mirrors Mnemo.Host/Contracts/TrashDto.cs which is authoritative.

export interface TrashEntryDto {
  id: string
  kind: string
  itemId: string
  title: string
  origin: string | null
  containedCount: number
  batchId: string
  deletedAt: string
  expiresAt: string
  sourceAvailable: boolean
}

export interface TrashActionDto {
  batchId: string
  entries: TrashEntryDto[]
  skippedCount: number
  /** Rows after the first failure that were not taken. Only a batch row trash that failed partway sets it. */
  failedCount?: number
}

export interface TrashPageDto {
  entries: TrashEntryDto[]
  nextCursor: string | null
}

export interface TrashCountDto {
  count: number
  // Absent on a host that predates this field.
  byKind?: Record<string, number>
}

export type TrashRestoreOutcome =
  | "restored"
  | "missing"
  | "rooted"
  | "destination_required"
  | "container_held"
  | "no_longer_generated"

export interface TrashRestoreResultDto {
  entryId: string
  kind: string
  itemId: string
  title: string
  outcome: TrashRestoreOutcome
  destinationId: string | null
  destinationName: string | null
}

export interface TrashRestoreResponseDto {
  results: TrashRestoreResultDto[]
  restoredCount: number
  pendingCount: number
}

export interface TrashPurgeResultDto {
  entryId: string
  title: string
  purged: boolean
  blockingEntryIds: string[]
}

export interface TrashEmptyResultDto {
  purgedCount: number
  blocked: TrashPurgeResultDto[]
}
