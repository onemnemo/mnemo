// ASP.NET Core emits these field names in camelCase.

import type { TrashActionDto } from "@/trash/types"

export interface DueCountsDto {
  "new": number
  learning: number
  due: number
  total: number
}

// Dates are ISO 8601 strings.
export interface DeckSummaryDto {
  id: string
  folderId: string | null
  name: string
  description: string | null
  tags: string[]
  presetId: string
  sortOrder: number
  totalCards: number
  activeCards: number
  suspendedCards: number
  dueCounts: DueCountsDto
  retentionPercent: number
  // Zero means it has no basis and must not be drawn as 0%.
  retentionSampleSize: number
  lastStudied: string | null
  // An opaque token rather than a glyph.
  icon: string | null
  createdAt: string
  updatedAt: string
}

export interface FolderDto {
  id: string
  name: string
  parentId: string | null
  order: number
}

// A null preset falls back to the shared Standard preset.
export interface CreateDeckDto {
  name: string
  folderId: string | null
  presetId: string | null
}

// Full replace of the editable header fields. Not a patch.
export interface UpdateDeckDto {
  name: string
  description: string | null
  tags: string[]
  icon: string | null
}

// A null folder is the library root.
export interface MoveDeckDto {
  folderId: string | null
  sortOrder: number
}

// Only today's entry has a non-zero new count. A later day would be a guess.
export interface ForecastDayDto {
  day: string
  due: number
  "new": number
}

export interface DeckForecastDto {
  deckId: string
  days: ForecastDayDto[]
}

// The host sends flashcard enums as lowercase tokens.

export type CardType = "classic" | "cloze" | "occlusion"
export type CardState = "active" | "suspended"
export type FsrsState = "new" | "learning" | "review" | "relearning"

// The flagged filter also matches suspended cards.
export type CardStateFilter = "all" | "due" | "new" | "learning" | "suspended" | "flagged"

export type CardSort = "due" | "front" | "type" | "reps" | "lapses" | "created"

export type CardSide = "front" | "back"

export interface CardAttachmentDto {
  id: string
  side: string
  displayName: string
  sizeBytes: number
  caption: string | null
  // Null when the file sits outside the managed images directory.
  assetId: string | null
}

export interface CardAssetDto {
  assetId: string
  displayName: string
  sizeBytes: number
}

// An unchanged attachment sends its id and keeps its stored file.
export interface CardAttachmentInputDto {
  id: string | null
  assetId: string | null
  side: CardSide
  displayName: string | null
  caption: string | null
}

// Coordinates are fractions of the image.
export interface OcclusionMaskDto {
  id: string
  shape: "rect" | "ellipse" | "polygon"
  x: number
  y: number
  w: number
  h: number
  points: [number, number][] | null
  label: string | null
  group: string | null
  order: number
}

export interface OcclusionDto {
  mode: "hideAll" | "hideOne"
  masks: OcclusionMaskDto[]
  askedIds: string[]
  back: string
  // Null when the file sits outside the managed images directory.
  imageAssetId: string | null
}

// The occlusion field is filled only where one card is shown.
export interface CardDto {
  id: string
  deckId: string
  type: CardType
  front: string
  back: string
  tags: string[]
  state: CardState
  isFlagged: boolean
  attachments: CardAttachmentDto[]
  createdAt: string
  updatedAt: string
  occlusion?: OcclusionDto | null
}

export interface CardScheduleDto {
  dueDate: string
  stability: number | null
  difficulty: number | null
  reps: number
  lapses: number
  fsrsState: FsrsState
  learningStepIndex: number
  lastReviewedAt: string | null
}

export interface CardTypeFieldDto {
  id: string
  name: string
  hint: string | null
}

export interface CardTypeLayoutDto {
  id: string
  name: string
  front: string
  back: string
  // Field id that must hold a value for this layout to make a card or null to always fire.
  requires: string | null
}

// The server keeps the stored generator and isBuiltIn values. They are never sent.
export interface CardTypeDto {
  id: string
  name: string
  isBuiltIn: boolean
  fields: CardTypeFieldDto[]
  sortFieldId: string
  layouts: CardTypeLayoutDto[]
  generator: string | null
  generateFrom: string | null
  createdAt: string
  updatedAt: string
}

export interface CardTypeSummaryDto {
  type: CardTypeDto
  factCount: number
}

// Only the server knows which layouts stop firing. The client cannot compute this.
export interface CardTypePreflightDto {
  removedCardCount: number
  affectedFactCount: number
}

export interface SaveCardTypeDto {
  id: string | null
  name: string
  fields: CardTypeFieldDto[]
  sortFieldId: string
  layouts: CardTypeLayoutDto[]
}

export interface FactMediaDto {
  fieldId: string
  attachments: CardAttachmentDto[]
}

export interface FactDto {
  id: string
  deckId: string
  typeId: string
  // A field with no entry is empty.
  values: Record<string, string>
  media: FactMediaDto[]
  tags: string[]
  isFlagged: boolean
  createdAt: string
  updatedAt: string
  /** Field id to the text another device wrote at the same time. The field holds the newer edit. */
  syncConflicts?: Record<string, string> | null
}

export interface FactMediaInputDto {
  fieldId: string
  attachments: CardAttachmentInputDto[]
}

export interface SaveFactDto {
  id: string | null
  deckId: string
  typeId: string
  values: Record<string, string>
  media: FactMediaInputDto[]
  tags: string[]
}

export interface FactSavedDto {
  fact: FactDto
  cards: CardDto[]
  added: number
  removed: number
}

export interface CardViewDto {
  card: CardDto
  schedule: CardScheduleDto
  // Counts only cards a session would draw. Null otherwise.
  introPosition?: number | null
}

// offset and limit are the effective values the server used.
export interface CardPageDto {
  items: CardViewDto[]
  totalCount: number
  offset: number
  limit: number
}

/** `days` counts study days from today, with 0 being today. */
export interface SetCardsDueDto {
  cardIds: string[]
  // Counts study days from today. Zero is today.
  days: number
  // Also rewrites each card's stability so the scheduler matches the new spacing.
  matchInterval: boolean
}

export interface ResetCardsDto {
  cardIds: string[]
  // With keepCounts off reps and lapses are zeroed. The review log is kept either way.
  keepCounts: boolean
}

export type QueuePlace = "start" | "end" | "at"

/** `position` is one-based and only read for "at". */
export interface RepositionCardsDto {
  cardIds: string[]
  place: QueuePlace
  // One-based. Read only for at.
  position: number | null
}

export interface NewQueueDto {
  count: number
}

export type SessionMode = "review" | "cram" | "test"
export type SessionScope = "due" | "all"
export type ReviewGrade = "again" | "hard" | "good" | "easy"
export type AutoReveal = "off" | "five-seconds" | "ten-seconds"

export interface StudyProgressDto {
  // They do not sum to total mid session. A card graded back into a learning step is in neither group until it graduates.
  "new": number
  learning: number
  due: number
  completed: number
  total: number
}

// Preformatted for display.
export interface StudyIntervalsDto {
  again: string
  hard: string
  good: string
  easy: string
}

export interface StudySessionDto {
  // current.front keeps its cloze markers. The client masks the prompt.
  sessionId: string
  deckId: string
  deckName: string
  mode: SessionMode
  scope: SessionScope
  writesSchedule: boolean
  autoReveal: AutoReveal
  startedEmpty: boolean
  isFinished: boolean
  canUndo: boolean
  graded: number
  current: CardDto | null
  progress: StudyProgressDto
  // Null exactly when there is no current card.
  intervals: StudyIntervalsDto | null
}

export interface StartStudySessionDto {
  deckId: string
  mode: SessionMode
  scope: SessionScope | null
  // With aheadDays set the review covers cards due in the next that many days.
  aheadDays?: number
}

export interface GradeCardDto {
  // The server refuses a grade for anything but the head of its queue with 409 so a retried request cannot grade the next card.
  cardId: string
  grade: ReviewGrade
}

export interface CreateCardDto {
  type: CardType
  front: string
  back: string
  tags: string[]
  attachments: CardAttachmentInputDto[]
}

// Full replace of the editable content fields. Not a patch.
export interface UpdateCardDto {
  type: CardType
  front: string
  back: string
  tags: string[]
  attachments: CardAttachmentInputDto[]
  deckId: string | null
}

export interface TestQueueDto {
  deckId: string
  deckName: string
  // Stamped by the server and echoed back so elapsed time uses one clock.
  startedAt: string
  cards: CardDto[]
}

export interface RetakeTestQueueDto {
  cardIds: string[]
}

// The score is derived on the server.
export interface RecordTestAttemptDto {
  startedAt: string
  gotIt: number
  close: number
  missed: number
}

export interface TestResultDto {
  scorePct: number
  deltaVsPrevious: number | null
  hasBest: boolean
  bestScorePct: number
  // The trend includes the attempt just recorded so it needs two points before a line means anything.
  trend: number[]
}

export interface RecordTestActivityDto {
  startedAt: string
  cardsTested: number
}

export interface TestAttemptDto {
  id: string
  deckId: string
  startedAt: string
  completedAt: string
  cardsTested: number
  gotItCount: number
  closeCount: number
  missedCount: number
  scorePct: number
}

export interface TestSummaryDto {
  hasAttempts: boolean
  latestScorePct: number
  previousScorePct: number | null
  bestScorePct: number
  // Null with no earlier attempt. That is not a delta of zero. Scores are unrounded and each caller rounds its own way.
  deltaVsPrevious: number | null
  attemptCount: number
  latest: TestAttemptDto | null
}

export interface RetentionTrendPointDto {
  // A bare ISO date with no time or zone.
  day: string
  // Null on a day with no reviews. That means no data, not 0%.
  retentionPercent: number | null
  reviewsCount: number
}

export type SchedulingAlgorithm = "fsrs"

export type LeechAction = "none" | "tag" | "suspend"

export interface PresetDto {
  id: string
  name: string
  newPerDay: number
  maxReviewsPerDay: number
  algorithm: SchedulingAlgorithm
  // A fraction. Not a percentage.
  desiredRetention: number
  learningSteps: number[]
  shuffleOrder: boolean
  buryRelated: boolean
  autoReveal: AutoReveal
  // The local hour from 0 to 23. Anything before it counts as yesterday.
  nextDayStartsAtHour: number
  leechThreshold: number
  leechAction: LeechAction
  deckCount: number
  isStandard: boolean
  // Null while the preset uses the published defaults.
  weights: number[] | null
  createdAt: string
  updatedAt: string
}

// Fields with no editor are kept on the server and not sent back.
export interface SavePresetDto {
  name: string
  newPerDay: number
  maxReviewsPerDay: number
  desiredRetention: number
  learningSteps: number[]
  shuffleOrder: boolean
  buryRelated: boolean
  autoReveal: AutoReveal
  leechThreshold: number
  leechAction: LeechAction
}

// Whether a fit had enough history to learn from.
export type OptimizationStatus = "fitted" | "not-enough-reviews"

export interface OptimizeWeightsDto {
  status: OptimizationStatus
  // Kept so a fit can be undone without knowing the defaults.
  currentWeights: number[]
  weights: number[]
  reviewsAvailable: number
  reviewsUsed: number
  reviewsScored: number
  minimumReviews: number
  // Null when there was too little history to score.
  lossBefore: number | null
  lossAfter: number | null
}

// The fit stores nothing. Applying the weights is a second request.
export interface SaveWeightsDto {
  weights: number[] | null
}

// --- Import / export -------------------------------------------------------

// Only .mnemo packages have ids to collide on.
export type ConflictPolicy = "KeepBoth" | "Skip" | "Replace"

// Never English prose on its own. Render it with useT rather than displaying key directly.
export interface TransferWarningDto {
  key: string
  params: Record<string, string>
  // Set on a counted warning with a literal pair. It holds the singular key.
  oneKey?: string | null
  count?: number | null
  severity?: "warning" | "info"
}

export interface TransferFormatDto {
  formatId: string
  displayName: string
  extensions: string[]
  supportsImport: boolean
  supportsExport: boolean
  // Absent reads as true. That matches the server default. Formats without file ids report false.
  supportsConflictPolicy?: boolean
}

export interface TransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  canImport: boolean
  // Null for .mnemo because the count is unknown until import.
  cardCount: number | null
  warnings: TransferWarningDto[]
  // Only the package format fills this.
  evidence?: PackageEvidenceDto | null
}

export interface PackageEvidenceDto {
  kind: string
  collectionId: string | null
  fromThisCollection: boolean
  createdAtUtc: string | null
  createdByAppVersion: string | null
  canRead: boolean
  payloads: PayloadEvidenceDto[]
}

export interface PayloadEvidenceDto {
  payloadType: string
  payloadVersion: number
  supportedPayloadVersion: number
  canRead: boolean
  inPackage: number
  alreadyHere: number
  newHere: number
  missingFromPackage: number
  // Cards in covered decks that the file does not hold and a replace would destroy.
  replaceWouldDiscard: number
}

export interface TransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  targetFolderId?: string | null
}

export interface TransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedCards: number
  warnings: TransferWarningDto[]
  errors: TransferWarningDto[]
}

export interface TransferExportDto {
  formatId: string
  deckIds: string[]
  folderIds?: string[]
  // Both are sent as deck ids so only the caller can tell which one was asked for.
  kind?: string
}

export interface NoteTransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  canImport: boolean
  // A package reads its manifest. A markdown file is always one note.
  noteCount: number | null
  warnings: TransferWarningDto[]
  evidence?: PackageEvidenceDto | null
}

export interface NoteTransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  // A package restores its own structure and ignores this.
  targetFolderId?: string | null
  folderPaths?: Record<string, string>
  // Staged image id to its path inside a picked folder.
  images?: Record<string, string>
}

export interface NoteTransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedNotes: number
  warnings: TransferWarningDto[]
  errors: TransferWarningDto[]
  // Set only when the request created exactly one new note.
  openNoteId?: string | null
}

export interface NoteTransferExportDto {
  formatId: string
  noteIds: string[]
  folderIds?: string[]
}

export interface MindmapTransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  canImport: boolean
  // Read from the package manifest.
  mapCount: number | null
  warnings: TransferWarningDto[]
  evidence?: PackageEvidenceDto | null
}

export interface MindmapTransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  targetFolderId?: string | null
}

export interface MindmapTransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedMaps: number
  warnings: TransferWarningDto[]
  errors: TransferWarningDto[]
}

export interface MindmapTransferExportDto {
  formatId: string
  mapIds: string[]
  folderIds?: string[]
}

// --- Notes -----------------------------------------------------------------

export interface NoteSummaryDto {
  id: string
  // The id that crosses the tool boundary. id stays internal.
  sid: string
  // Send it back as baseVer so a stale write is caught.
  ver: number
  title: string
  folderId: string | null
  parentNoteId: string | null
  order: number
  isFavorite: boolean
  createdAt: string
  modifiedAt: string
  emoji: string | null
  // An unrecognised token reads as no cover.
  cover: string | null
  // Opaque JSON. Parse it with parseCoverCrop.
  coverCrop: string | null
  tags: string[]
  // Only the list sends it. A note body answers for itself.
  isEmpty?: boolean
  /** The database this note is a row of. Absent for any other note, which reads as null. */
  databaseId?: string | null
  /** The database this note is the page of. Absent for any other note, which reads as null. */
  pageDatabaseId?: string | null
}

export interface NoteDto extends NoteSummaryDto {
  content: string
  // Typed unknown because legacy variants exist. Read it with parseBlocks. Null means a note written before the block editor.
  blocks: unknown[] | null
}

export interface CreateNoteDto {
  title?: string | null
  folderId?: string | null
  parentNoteId?: string | null
}

// Each new edit needs its own requestId. A replayed one counts as already applied.
export interface CommitNoteContentDto {
  baseVer: number
  requestId: string
  blocks: unknown[]
}

/** Replaces `removed` top-level blocks from index `from`. `count` and `sidHash` describe the top-level blocks afterwards. */
export interface CommitNoteChangeDto {
  baseVer: number
  requestId: string
  from: number
  removed: number
  count: number
  sidHash: number
  blocks: unknown[]
}

export interface NoteCommitResultDto {
  /** Mismatch answers a change that does not fit the stored note. Nothing was written. */
  outcome: "Applied" | "AlreadyApplied" | "Stale" | "NotFound" | "Mismatch"
  ver: number
}

// A full replace. Content is never written this way.
export interface UpdateNoteMetadataDto {
  title: string
  folderId: string | null
  parentNoteId: string | null
  order: number
  isFavorite: boolean
  emoji: string | null
  cover: string | null
  coverCrop: string | null
  // Omitted keeps the stored tags. A list replaces them.
  tags?: string[]
}

export interface NoteAssetDto {
  // An image block stores this id in its path.
  assetId: string
  displayName: string
  sizeBytes: number
}

export interface NoteAssetSessionDto {
  sessionId: string
}

export interface NoteFolderDto {
  id: string
  name: string
  parentId: string | null
  order: number
}

export interface SaveNoteFolderDto {
  name: string
  parentId: string | null
  order: number
}

// A save replaces the whole board. The host re-stamps schemaVersion on every save so a stale number cannot downgrade the row.
export interface OverviewLayoutDto {
  schemaVersion: number
  // Always default until multiple board profiles ship.
  profileId: string
  widgets: WidgetInstanceDto[]
}

// A column or row of -1 means unassigned. It is not invalid.
export interface WidgetInstanceDto {
  instanceId: string
  widgetId: string
  size: WidgetSizeDto
  column: number
  row: number
  order: number
  // String encoded and culture invariant. Only the owning widget reads them back.
  settings: Record<string, string>
}

/** Grid units, not pixels. */
export interface WidgetSizeDto {
  columns: number
  rows: number
}

export interface StatRecordDto {
  ns: string
  kind: string
  key: string
  updatedAt: string
  fields: Record<string, StatValueDto>
}

// A different spelling would silently read as absent.
export type StatValueKind = "boolean" | "integer" | "decimal" | "string" | "dateTime"

// The value is a string so a count past 2^53 keeps its precision.
export interface StatValueDto {
  type: StatValueKind
  value: string
}

// Reads the row the host wrote, which a UTC date may not name.
export interface StudyDayDto {
  dayStartHour: number
  today: string
}

export type SearchResultType =
  | "deck"
  | "flashcard"
  | "note"
  | "mindmap"
  | "setting"
  | "navigation"

export interface SearchFlashcardMetadataDto {
  deckId: string | null
  deckTitle: string | null
  frontText: string | null
  backText: string | null
  tags: string[]
}

// Build the navigation target from type. A flashcard uses flashcard.deckId with id.
export interface SearchResultItemDto {
  id: string
  type: SearchResultType
  providerId: string
  title: string
  subtitle: string | null
  preview: string | null
  groupName: string
  groupId: string | null
  score: number
  href: string | null
  flashcard: SearchFlashcardMetadataDto | null
  folderId: string | null
  deckId: string | null
  modifiedAt: string | null
}

export interface SearchResultGroupDto {
  groupKey: string
  groupDisplayName: string
  groupOrder: number
  resultType: SearchResultType
  items: SearchResultItemDto[]
  totalMatched: number
  hasMore: boolean
}

export interface GlobalSearchResponseDto {
  groups: SearchResultGroupDto[]
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseDto. `properties` and `views` are the
 * stored JSON arrays; an element the host could not read is sent as it was stored, so read each one
 * defensively. For a `page` database `title` is the host note's title.
 */
export interface DatabaseDto {
  id: string
  title: string
  placement: "inline" | "page" | (string & {})
  hostNoteId: string
  isLive: boolean
  properties: unknown[]
  views: unknown[]
  createdAt: string
  updatedAt: string
  /** On the answer of a schema edit: what the edit replaced. Absent when it changed nothing. */
  previous?: SchemaPreviousDto
}

/**
 * What a schema edit replaced, as the host reports it under `previous`: the stored values, before the
 * edit, of the fields it changed. A field that was absent is null. `afterOptionId` is an option's place,
 * the option before it or null for the first.
 */
export interface SchemaPreviousDto {
  title?: string
  properties?: { id: string; fields: Record<string, unknown> }[]
  options?: { propertyId: string; optionId: string; fields: Record<string, unknown> }[]
  views?: { id: string; fields: Record<string, unknown> }[]
  removedViews?: { index: number; view: unknown }[]
  addedViews?: string[]
  addedProperties?: string[]
  addedOptions?: { propertyId: string; optionId: string }[]
  /** The cells a type change rewrote, by note id. */
  cells?: { propertyId: string; before: Record<string, unknown>; after: Record<string, unknown> }[]
}

/** One change of `POST /api/databases/{id}/schema/restore`. */
export type SchemaRestoreChange =
  | { kind: "property"; propertyId: string; expect: Record<string, unknown>; set: Record<string, unknown>; clear?: string[] }
  | { kind: "option"; propertyId: string; optionId: string; expect: Record<string, unknown>; set: Record<string, unknown>; clear?: string[] }
  | { kind: "view"; viewId: string; expect: Record<string, unknown>; set: Record<string, unknown>; clear?: string[] }
  | { kind: "view-insert"; view: unknown; index: number }
  | { kind: "view-remove"; viewId: string; expect: Record<string, unknown> }
  | { kind: "title"; expect: string; set: string }
  /** `type` is the type the property has once the other changes are made. */
  | { kind: "cells"; propertyId: string; type: string; expect: Record<string, unknown>; set: Record<string, unknown> }

/** Mirrors SchemaRestoreResultDto. `skipped` carries the index of a change that was left alone and why. */
export interface SchemaRestoreResultDto {
  database: DatabaseDto
  applied: number[]
  skipped: { index: number; reason: "changed" | "deleted" | "invalid" }[]
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseRowDto. `values` is the stored object
 * of cells keyed by property id, each `{ t, v }`; decode them with `decodeCell`. `held` is true when
 * the trash holds the row's note.
 */
export interface DatabaseRowDto {
  noteId: string
  title: string
  emoji: string | null
  createdAt: string | null
  modifiedAt: string | null
  /** When the row's cells last changed. */
  updatedAt: string
  sortKey: string
  /** The row's key by view id, for the views it was placed in. Left out when there are none. */
  orders?: Record<string, string>
  values: Record<string, unknown>
  held: boolean
  /** Set by a cell write: what the cells it changed held before. */
  previous?: CellPreviousDto[]
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs CellPreviousDto. `propertyId` is `title` for a
 * title, whose `value` is then a string. `value` is null when the cell was empty.
 */
export interface CellPreviousDto {
  noteId: string
  propertyId: string
  value: unknown
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs BatchSkipDto. `propertyId` is empty when the whole row was skipped. */
export interface BatchSkipDto {
  noteId: string
  propertyId: string
  reason: "missing" | "held" | "readonly" | "changed" | "deleted" | "option"
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs BatchWriteDto. */
export interface BatchWriteDto {
  noteId: string
  set?: Record<string, unknown>
  clear?: string[]
  title?: string
  expect?: Record<string, unknown>
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseBatchDto. */
export interface DatabaseBatchDto {
  writes?: BatchWriteDto[]
  newRows?: { afterRowId?: string | null; viewId?: string | null; rows: { title?: string; set?: Record<string, unknown>; clear?: string[] }[] }
  newOptions?: Record<string, { name: string; color?: string | null }[]>
  guarded?: boolean
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseBatchResultDto. */
export interface DatabaseBatchResultDto {
  rows: DatabaseRowDto[]
  created: string[]
  previous: CellPreviousDto[]
  skipped: BatchSkipDto[]
  database?: DatabaseDto
  refetch?: boolean
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs CreateDatabaseDto. A `page` database is a note
 * of its own, filed in `folderId` or under `parentNoteId` and named `title`. An `inline` database
 * belongs to the note `hostNoteId`, and `title` names the database.
 */
export interface CreateDatabaseDto {
  placement: "inline" | "page"
  hostNoteId?: string | null
  folderId?: string | null
  title?: string | null
  parentNoteId?: string | null
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseListItemDto. For a `page` database
 * `title` is the host note's title.
 */
export interface DatabaseListItemDto {
  id: string
  title: string
  placement: "inline" | "page" | (string & {})
  hostNoteId: string
  isLive: boolean
  updatedAt: string
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs TrashDatabaseRowsDto. */
export interface TrashDatabaseRowsDto {
  noteIds: string[]
  /** A row whose cells or title differ is left alone and listed in `changed`. */
  expect?: Record<string, { values?: Record<string, unknown>; title?: string }>
}

/**
 * Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs TrashDatabaseRowsResultDto. `skipped` lists the
 * requested rows the trash already held or that are not rows of the database, which are not in `action`.
 * `changed` lists the rows an `expect` kept out.
 */
export interface TrashDatabaseRowsResultDto {
  action: TrashActionDto
  skipped: string[]
  changed?: string[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseCreatedDto. */
export interface DatabaseCreatedDto {
  database: DatabaseDto
  hostNoteId: string
  rows: DatabaseRowDto[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs CreateDatabaseRowDto. */
export interface CreateDatabaseRowDto {
  afterRowId?: string | null
  beforeRowId?: string | null
  /** The view the neighbours are in. The row goes to the end of the other views. */
  viewId?: string | null
  cells?: Record<string, unknown>
  /** Property ids that start empty, so a status does not take its starting option. */
  clear?: string[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs SetDatabaseCellsDto. */
export interface SetDatabaseCellsDto {
  set?: Record<string, unknown>
  clear?: string[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs MoveDatabaseRowDto. */
export interface MoveDatabaseRowDto {
  afterRowId?: string | null
  beforeRowId?: string | null
  viewId: string
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs RestoreRowPlaceDto. */
export interface RestoreRowPlaceDto {
  viewId: string
  expect: string | null
  set: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseDto.cs DatabaseRowPlacedDto. */
export interface DatabaseRowPlacedDto {
  row: DatabaseRowDto
  previousKey: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs NewDatabaseOptionDto. `group` is for status options only. */
export interface NewDatabaseOptionDto {
  name: string
  color?: string | null
  group?: "todo" | "doing" | "done" | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs AddDatabasePropertyDto. */
export interface AddDatabasePropertyDto {
  name: string
  type: string
  viewId?: string | null
  afterPropertyId?: string | null
  /** Before the first column of `viewId`. Needs `viewId` and is refused with `afterPropertyId`. */
  atStart?: boolean
  options?: NewDatabaseOptionDto[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs DuplicateDatabasePropertyDto. */
export interface DuplicateDatabasePropertyDto {
  name: string
  viewId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs EditDatabasePropertyDto. */
export interface EditDatabasePropertyDto {
  set?: {
    name?: string
    type?: string
    deleted?: boolean
    options?: NewDatabaseOptionDto[]
    description?: string
    format?: string
    decimals?: number
    currency?: string
    unit?: string
    hour12?: boolean
    default?: string
  }
  clear?: ("description" | "format" | "decimals" | "currency" | "unit" | "hour12" | "default")[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs AddDatabaseOptionDto. */
export interface AddDatabaseOptionDto {
  name: string
  color?: string | null
  group?: "todo" | "doing" | "done" | null
  afterOptionId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs EditDatabaseOptionDto. */
export interface EditDatabaseOptionDto {
  set?: { name?: string; color?: string; group?: "todo" | "doing" | "done"; deleted?: boolean }
  clear?: "color"[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseSchemaDto.cs MoveDatabaseOptionDto. */
export interface MoveDatabaseOptionDto {
  afterOptionId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs AddDatabaseViewDto. */
export interface AddDatabaseViewDto {
  name: string
  layout: "table" | "board" | "list"
  /** The view whose row order the new one starts with. */
  orderFromViewId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs EditDatabaseViewDto. `widths` and `calcs` merge, `group` replaces the whole group. `clear` of `sorts` or `filters` empties that list. */
export interface EditDatabaseViewDto {
  set?: {
    name?: string
    layout?: "table" | "board" | "list"
    openIn?: "peek" | "page"
    visible?: string[]
    widths?: Record<string, number>
    calcs?: Record<string, string>
    showIcon?: boolean
    group?: { propertyId: string; hideEmpty?: boolean; hidden?: string[] }
  }
  clear?: ("visible" | "widths" | "calcs" | "showIcon" | "group" | "sorts" | "filters")[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs AddViewFilterDto. `value` is any JSON value except null. */
export interface AddViewFilterDto {
  propertyId: string
  condition: string
  value?: NonNullable<unknown>
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs EditViewFilterDto. */
export interface EditViewFilterDto {
  set?: { propertyId?: string; condition?: string; value?: NonNullable<unknown> }
  clear?: "value"[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs AddViewSortDto. */
export interface AddViewSortDto {
  propertyId: string
  direction: "asc" | "desc"
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs EditViewSortDto. There are no `clear` keys. */
export interface EditViewSortDto {
  set?: { propertyId?: string; direction?: "asc" | "desc" }
  clear?: never[]
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs MoveDatabaseViewDto. */
export interface MoveDatabaseViewDto {
  afterViewId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/Databases/DatabaseViewDto.cs MoveViewSortDto. */
export interface MoveViewSortDto {
  afterSortId?: string | null
}
