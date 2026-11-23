// Hand-mirrors the C# DTO contracts defined in Mnemo.Host/Contracts. The C#
// side is authoritative; field names are the camelCase forms the minimal API
// emits (ASP.NET Core's default naming policy). Keep this file the single place
// TS deck types live; do not redeclare deck shapes elsewhere.

/** Mirrors Mnemo.Host/Contracts/DueCountsDto.cs. */
export interface DueCountsDto {
  "new": number
  learning: number
  due: number
  total: number
}

/** Mirrors Mnemo.Host/Contracts/DeckSummaryDto.cs DeckCoverDto. A deck's first card, for its library tile. */
export interface DeckCoverDto {
  type: CardType
  front: string
}

/** Mirrors Mnemo.Host/Contracts/DeckSummaryDto.cs. Dates are ISO 8601 strings. */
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
  /** Reviews behind `retentionPercent`. Zero means it has no basis and must not be drawn as 0%. */
  retentionSampleSize: number
  lastStudied: string | null
  /** The deck's chosen mark, or null for the neutral fallback. An opaque token, not a glyph. */
  icon: string | null
  createdAt: string
  updatedAt: string
  /** Filled by the deck list only. Null on a single deck and on a deck with no cards. */
  cover?: DeckCoverDto | null
}

/** Mirrors Mnemo.Host/Contracts/FlashcardLibraryDto.cs FolderDto. */
export interface FolderDto {
  id: string
  name: string
  parentId: string | null
  order: number
}

/** Body for creating a deck. A null preset falls back to the shared Standard preset. */
export interface CreateDeckDto {
  name: string
  folderId: string | null
  presetId: string | null
}

/** Body for updating a deck. Full replace of the editable header fields, not a patch. */
export interface UpdateDeckDto {
  name: string
  description: string | null
  tags: string[]
  icon: string | null
}

/** Body for re-homing a deck; a null folder is the library root. */
export interface MoveDeckDto {
  folderId: string | null
  sortOrder: number
}

/**
 * Mirrors Mnemo.Host/Contracts/ForecastDayDto.cs. One column of the review forecast; `day` is a
 * bare UTC date, the same key shape the statistics records carry.
 *
 * Only today's entry has a non-zero `new`: it is today's remaining new allowance, and a future
 * day's would be a guess about how much studying happens between now and then.
 */
export interface ForecastDayDto {
  day: string
  due: number
  "new": number
}

/** Mirrors Mnemo.Host/Contracts/DeckForecastDto.cs. One deck's forecast, today first. */
export interface DeckForecastDto {
  deckId: string
  days: ForecastDayDto[]
}

// Card shapes. The host maps every flashcard enum to a lowercase token rather than
// letting it serialize as an integer, so these mirror as string unions - see
// Mnemo.Host/Contracts/FlashcardWire.cs.

export type CardType = "classic" | "cloze" | "occlusion"
export type CardState = "active" | "suspended"
export type FsrsState = "new" | "learning" | "review" | "relearning"

/** The card-table filter chips. Note "flagged" is the one filter that also matches suspended cards. */
export type CardStateFilter = "all" | "due" | "new" | "learning" | "suspended" | "flagged"

export type CardSort = "due" | "front" | "type" | "reps" | "lapses" | "created"

/** One side of a card an attachment belongs to. */
export type CardSide = "front" | "back"

/** Mirrors Mnemo.Host/Contracts/FlashcardCardDto.cs CardAttachmentDto. */
export interface CardAttachmentDto {
  id: string
  side: string
  displayName: string
  sizeBytes: number
  caption: string | null
  /** Null when the stored file sits outside the managed images directory and cannot be served. */
  assetId: string | null
}

/** Mirrors Mnemo.Host/Contracts/FlashcardCardDto.cs CardAssetDto. */
export interface CardAssetDto {
  assetId: string
  displayName: string
  sizeBytes: number
}

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardCardDto.cs CardAttachmentInputDto. `id` names an
 * attachment the card already has, `assetId` a freshly uploaded image. Either may be set, and
 * an unchanged attachment carries both; `id` wins, which is what keeps its stored file.
 */
export interface CardAttachmentInputDto {
  id: string | null
  assetId: string | null
  side: CardSide
  displayName: string | null
  caption: string | null
}

/** Mirrors Mnemo.Host/Contracts/OcclusionDto.cs OcclusionMaskDto. Coordinates are fractions of the image. */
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

/**
 * Mirrors Mnemo.Host/Contracts/OcclusionDto.cs. What review needs to draw an image occlusion card,
 * read from the fact when the card is served.
 */
export interface OcclusionDto {
  mode: "hideAll" | "hideOne"
  masks: OcclusionMaskDto[]
  /** The masks this card asks; several for a group. */
  askedIds: string[]
  /** The fact's Back text, empty when it has none. */
  back: string
  /** Null when the image file sits outside the managed images directory and cannot be served. */
  imageAssetId: string | null
}

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardCardDto.cs CardDto. `occlusion` is filled only where one
 * card is shown (the study session's current card, a card fetched by id, test queues).
 */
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

/** Mirrors Mnemo.Host/Contracts/FlashcardCardDto.cs CardScheduleDto. */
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

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs CardTypeFieldDto. */
export interface CardTypeFieldDto {
  id: string
  name: string
  hint: string | null
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs CardTypeLayoutDto. */
export interface CardTypeLayoutDto {
  id: string
  name: string
  front: string
  back: string
  /** Field id that must hold a value for this layout to make a card, or null to always fire. */
  requires: string | null
}

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs CardTypeDto. `generator` and `isBuiltIn` are
 * reported but never sent: the server keeps whatever the stored type says.
 */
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

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs CardTypeSummaryDto. */
export interface CardTypeSummaryDto {
  type: CardTypeDto
  factCount: number
}

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs CardTypePreflightDto. What a proposed card
 * type save would take out of the collection, which only the server can work out: the client sees
 * which layouts a draft lists, not which of them stop firing against the material behind them.
 */
export interface CardTypePreflightDto {
  removedCardCount: number
  affectedFactCount: number
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs SaveCardTypeDto. */
export interface SaveCardTypeDto {
  id: string | null
  name: string
  fields: CardTypeFieldDto[]
  sortFieldId: string
  layouts: CardTypeLayoutDto[]
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs FactMediaDto. */
export interface FactMediaDto {
  fieldId: string
  attachments: CardAttachmentDto[]
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs FactDto. */
export interface FactDto {
  id: string
  deckId: string
  typeId: string
  /** Field id to authored text. A field with no entry is empty, not missing. */
  values: Record<string, string>
  media: FactMediaDto[]
  tags: string[]
  isFlagged: boolean
  createdAt: string
  updatedAt: string
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs FactMediaInputDto. */
export interface FactMediaInputDto {
  fieldId: string
  attachments: CardAttachmentInputDto[]
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs SaveFactDto. */
export interface SaveFactDto {
  id: string | null
  deckId: string
  typeId: string
  values: Record<string, string>
  media: FactMediaInputDto[]
  tags: string[]
}

/** Mirrors Mnemo.Host/Contracts/FlashcardFactDto.cs FactSavedDto. */
export interface FactSavedDto {
  fact: FactDto
  cards: CardDto[]
  added: number
  removed: number
}

/** A card paired with its schedule, as the deck table renders it. */
export interface CardViewDto {
  card: CardDto
  schedule: CardScheduleDto
  /** Place in the deck's new queue, counting only cards a session would draw. Null otherwise. */
  introPosition?: number | null
}

/** One page of cards. `offset` and `limit` are the effective values the server used. */
export interface CardPageDto {
  items: CardViewDto[]
  totalCount: number
  offset: number
  limit: number
}

// The reschedule batch bodies. Mirror Mnemo.Host/Contracts/FlashcardRescheduleDto.cs.

/** Mirrors SetCardsDueDto. `days` counts study days from today, zero being today. */
export interface SetCardsDueDto {
  cardIds: string[]
  days: number
  /** Also rewrite each card's stability so the new spacing is the one the scheduler believes in. */
  matchInterval: boolean
}

/** Mirrors ResetCardsDto. With `keepCounts` off the reps and lapses are zeroed; the review log is kept either way. */
export interface ResetCardsDto {
  cardIds: string[]
  keepCounts: boolean
}

export type QueuePlace = "start" | "end" | "at"

/** Mirrors RepositionCardsDto. `position` is one-based and read only for "at". */
export interface RepositionCardsDto {
  cardIds: string[]
  place: QueuePlace
  position: number | null
}

/** Mirrors NewQueueDto: how many active new cards a deck's queue holds. */
export interface NewQueueDto {
  count: number
}

// Study session shapes. The session lives on the server; the client names it by id and
// re-renders from the whole state every call returns.

export type SessionMode = "review" | "cram" | "test"
export type SessionScope = "due" | "all"
export type ReviewGrade = "again" | "hard" | "good" | "easy"
export type AutoReveal = "off" | "five-seconds" | "ten-seconds"

/**
 * Mirrors Mnemo.Host/Contracts/StudySessionDto.cs StudyProgressDto. New/learning/due count what
 * is left to see, completed counts what has left the queue, so they do not sum to total
 * mid-session: a card graded back into a learning step is in neither group until it graduates.
 */
export interface StudyProgressDto {
  "new": number
  learning: number
  due: number
  completed: number
  total: number
}

/** Mirrors Mnemo.Host/Contracts/StudySessionDto.cs StudyIntervalsDto. Preformatted, e.g. "10m". */
export interface StudyIntervalsDto {
  again: string
  hard: string
  good: string
  easy: string
}

/**
 * Mirrors Mnemo.Host/Contracts/StudySessionDto.cs StudySessionDto. `current.front` carries the
 * card's stored text, cloze markers included - masking the prompt and revealing the answer is
 * the client's job. `startedEmpty` with `isFinished` is the "all caught up" case, as opposed to
 * a session the reader worked through.
 */
export interface StudySessionDto {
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
  /** Grades still standing; drives the confirm-on-leave prompt and the recorded effort. */
  graded: number
  current: CardDto | null
  progress: StudyProgressDto
  /** Null exactly when there is no current card. */
  intervals: StudyIntervalsDto | null
}

/**
 * Body for starting a session. Scope only applies to cram; review always draws the schedule.
 * `aheadDays` turns a review into an ahead session: the cards due on the next that many days.
 */
export interface StartStudySessionDto {
  deckId: string
  mode: SessionMode
  scope: SessionScope | null
  aheadDays?: number
}

/**
 * Body for grading. `cardId` must be the card the reader is looking at: the server refuses a
 * grade aimed at anything but the head of its queue (409), so a double-tap or a retried request
 * cannot land on the next card instead of repeating the one it meant.
 */
export interface GradeCardDto {
  cardId: string
  grade: ReviewGrade
}

/** Body for creating a card. The server assigns id, timestamps and the initial schedule. */
export interface CreateCardDto {
  type: CardType
  front: string
  back: string
  tags: string[]
  attachments: CardAttachmentInputDto[]
}

/** Body for updating a card. Full replace of the editable content fields, not a patch. */
export interface UpdateCardDto {
  type: CardType
  front: string
  back: string
  tags: string[]
  attachments: CardAttachmentInputDto[]
  /** Re-homes the card when it names a different deck; null leaves it where it is. */
  deckId: string | null
}

// Test practice. Test scores itself and writes no schedule, so there is no session to hold: the
// whole queue crosses once and the client runs it, coming back only to record what happened.

/** Mirrors Mnemo.Host/Contracts/TestSessionDto.cs TestQueueDto. */
export interface TestQueueDto {
  deckId: string
  deckName: string
  /** Server-stamped and echoed back, so the elapsed time is measured on one clock. */
  startedAt: string
  cards: CardDto[]
}

/** Mirrors Mnemo.Host/Contracts/TestSessionDto.cs RetakeTestQueueDto. The cards to run again, by id. */
export interface RetakeTestQueueDto {
  cardIds: string[]
}

/** Mirrors Mnemo.Host/Contracts/TestSessionDto.cs RecordTestAttemptDto. The score is derived server-side. */
export interface RecordTestAttemptDto {
  startedAt: string
  gotIt: number
  close: number
  missed: number
}

/**
 * Mirrors Mnemo.Host/Contracts/TestSessionDto.cs TestResultDto. `trend` is chronological and
 * includes the attempt just recorded, so it takes two points before a line says anything.
 */
export interface TestResultDto {
  scorePct: number
  deltaVsPrevious: number | null
  hasBest: boolean
  bestScorePct: number
  trend: number[]
}

/** Mirrors Mnemo.Host/Contracts/TestSessionDto.cs RecordTestActivityDto. Sent when the screen goes away. */
export interface RecordTestActivityDto {
  startedAt: string
  cardsTested: number
}

/** Mirrors Mnemo.Host/Contracts/TestSessionDto.cs TestAttemptDto. One finished attempt. */
export interface TestAttemptDto {
  id: string
  deckId: string
  /** ISO 8601. */
  startedAt: string
  /** ISO 8601. */
  completedAt: string
  cardsTested: number
  gotItCount: number
  closeCount: number
  missedCount: number
  scorePct: number
}

/**
 * Mirrors Mnemo.Host/Contracts/TestSessionDto.cs TestSummaryDto. A deck's test history at a
 * glance.
 *
 * `deltaVsPrevious` is null when there is no earlier attempt to compare against, which is not the
 * same as a delta of zero. Scores are unrounded; each surface rounds them its own way.
 */
export interface TestSummaryDto {
  hasAttempts: boolean
  latestScorePct: number
  previousScorePct: number | null
  bestScorePct: number
  deltaVsPrevious: number | null
  attemptCount: number
  latest: TestAttemptDto | null
}

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardLibraryDto.cs RetentionTrendPointDto. One day on a deck's
 * retention trend; `day` is a bare ISO date with no time or zone.
 */
export interface RetentionTrendPointDto {
  day: string
  /** Null on a day with no reviews: no data, not 0%. */
  retentionPercent: number | null
  reviewsCount: number
}

// Scheduling presets. A deck names exactly one, and several decks can name the same one - which
// is why a preset carries the count of decks it would affect.

export type SchedulingAlgorithm = "fsrs"

/** What happens to a card that has lapsed as often as its preset allows. */
export type LeechAction = "none" | "tag" | "suspend"

/** Mirrors Mnemo.Host/Contracts/PresetDto.cs PresetDto. */
export interface PresetDto {
  id: string
  name: string
  newPerDay: number
  maxReviewsPerDay: number
  algorithm: SchedulingAlgorithm
  /** A fraction, not a percentage: 0.9 is the 90% the dialog shows. */
  desiredRetention: number
  learningSteps: number[]
  shuffleOrder: boolean
  buryRelated: boolean
  autoReveal: AutoReveal
  /** The local hour a study day rolls over at, 0 to 23. Anything before it counts as yesterday. */
  nextDayStartsAtHour: number
  /** How many lapses a card is allowed before the action below applies to it. */
  leechThreshold: number
  leechAction: LeechAction
  deckCount: number
  isStandard: boolean
  /** The fitted memory weights, or null while the preset schedules on the published defaults. */
  weights: number[] | null
  createdAt: string
  updatedAt: string
}

/**
 * Mirrors Mnemo.Host/Contracts/PresetDto.cs SavePresetDto. Smaller than PresetDto on purpose:
 * the id and timestamps are the server's, and the fields with no editor are carried forward
 * there rather than round-tripped through here.
 */
export interface SavePresetDto {
  name: string
  newPerDay: number
  maxReviewsPerDay: number
  desiredRetention: number
  learningSteps: number[]
  shuffleOrder: boolean
  buryRelated: boolean
  autoReveal: AutoReveal
  nextDayStartsAtHour: number
  leechThreshold: number
  leechAction: LeechAction
}

/** Whether a fit had enough history to learn from. Mirrors OptimizeWeightsDto's status tokens. */
export type OptimizationStatus = "fitted" | "not-enough-reviews"

/**
 * Mirrors Mnemo.Host/Contracts/FlashcardOptimizerDto.cs OptimizeWeightsDto. The result of a fit,
 * which stores nothing: the vector is offered, and applying it is a second request.
 */
export interface OptimizeWeightsDto {
  status: OptimizationStatus
  /** What the preset schedules on today, so a fit can be undone without knowing the defaults. */
  currentWeights: number[]
  weights: number[]
  reviewsAvailable: number
  reviewsUsed: number
  reviewsScored: number
  minimumReviews: number
  /** Null when there was too little history to score anything. */
  lossBefore: number | null
  lossAfter: number | null
}

/** Mirrors Mnemo.Host/Contracts/FlashcardOptimizerDto.cs SaveWeightsDto. Null means the defaults. */
export interface SaveWeightsDto {
  weights: number[] | null
}

// --- Import / export -------------------------------------------------------

/** How an import resolves an item that already exists. Only .mnemo packages carry ids to collide on. */
export type ConflictPolicy = "KeepBoth" | "Skip" | "Replace"

/**
 * Mirrors Mnemo.Host/Contracts/TransferWarningDto.cs. One warning from a transfer operation, as a
 * translation key resolved against the `TransferWarnings` namespace plus the values it needs.
 * Never English prose on its own: render it with `useT()` rather than displaying `key` directly.
 */
export interface TransferWarningDto {
  key: string
  params: Record<string, string>
  /** Set on a counted warning: the singular key, with `key` as the plural one. */
  oneKey?: string | null
  count?: number | null
  /** Absent reads as "warning". An "info" line is news, not a problem, and gets no warning treatment. */
  severity?: "warning" | "info"
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs TransferFormatDto. */
export interface TransferFormatDto {
  formatId: string
  displayName: string
  /** Lowercase and dotted, e.g. ".apkg". The first one is what an export of this format produces. */
  extensions: string[]
  supportsImport: boolean
  supportsExport: boolean
  /**
   * Whether importing this format reads the conflict policy. Optional only so a fixture built
   * before the server sent it still type-checks; absent reads as "it does", matching the server's
   * default. Formats whose files carry no ids to collide on report false and the choice is hidden.
   */
  supportsConflictPolicy?: boolean
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs TransferUploadDto. */
export interface TransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  /** False when the file staged but could not be read; the warnings say why. */
  canImport: boolean
  /** Null when the format cannot say how many cards it holds until it is imported (.mnemo). */
  cardCount: number | null
  warnings: TransferWarningDto[]
  /**
   * What importing the file would mean, worked out before anything is written. Only the package
   * format can say; every other format leaves it absent.
   */
  evidence?: PackageEvidenceDto | null
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs PackageEvidenceDto. */
export interface PackageEvidenceDto {
  /** "backup" for a whole collection, "export" for a chosen part of one. */
  kind: string
  collectionId: string | null
  /** Whether this installation wrote the file. It informs the reader; it decides nothing. */
  fromThisCollection: boolean
  createdAtUtc: string | null
  createdByAppVersion: string | null
  /** False when the file was written by a newer version than this one can read. */
  canRead: boolean
  payloads: PayloadEvidenceDto[]
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs PayloadEvidenceDto. */
export interface PayloadEvidenceDto {
  payloadType: string
  payloadVersion: number
  supportedPayloadVersion: number
  canRead: boolean
  inPackage: number
  alreadyHere: number
  newHere: number
  missingFromPackage: number
  /** Cards a replace would destroy: content in the decks it covers that the file does not carry. */
  replaceWouldDiscard: number
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs TransferImportDto. */
export interface TransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  /** The deck folder the import lands in. Null or absent means the top level. */
  targetFolderId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs TransferImportResultDto. */
export interface TransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedCards: number
  warnings: TransferWarningDto[]
  errors: string[]
}

/** Mirrors Mnemo.Host/Contracts/TransferDto.cs TransferExportDto. */
export interface TransferExportDto {
  formatId: string
  deckIds: string[]
  folderIds?: string[]
  /**
   * "backup" when the request covers the whole collection, "export" when it covers a chosen part.
   * Both go out as a list of deck ids, so only the caller knows which one was asked for.
   */
  kind?: string
}

/** Mirrors Mnemo.Host/Contracts/NoteTransferDto.cs NoteTransferUploadDto. */
export interface NoteTransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  /** False when the file staged but could not be read; the warnings say why. */
  canImport: boolean
  /** Notes the file will yield. A package reads its manifest; a markdown file is always one. */
  noteCount: number | null
  warnings: TransferWarningDto[]
  evidence?: PackageEvidenceDto | null
}

/** Mirrors Mnemo.Host/Contracts/NoteTransferDto.cs NoteTransferImportDto. */
export interface NoteTransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  /** Folder a markdown import lands in; a package restores its own structure and ignores it. */
  targetFolderId?: string | null
  /** By upload id, as "Vault/Biology". */
  folderPaths?: Record<string, string>
}

/** Mirrors Mnemo.Host/Contracts/NoteTransferDto.cs NoteTransferImportResultDto. */
export interface NoteTransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedNotes: number
  warnings: TransferWarningDto[]
  errors: string[]
  /** Set only when the request created exactly one new note. */
  openNoteId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/NoteTransferDto.cs NoteTransferExportDto. */
export interface NoteTransferExportDto {
  formatId: string
  noteIds: string[]
  folderIds?: string[]
}

/** Mirrors Mnemo.Host/Contracts/MindmapTransferDto.cs MindmapTransferUploadDto. */
export interface MindmapTransferUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
  formatId: string
  formatName: string
  /** False when the file staged but could not be read; the warnings say why. */
  canImport: boolean
  /** Maps the file will yield, read from the package manifest. */
  mapCount: number | null
  warnings: TransferWarningDto[]
  evidence?: PackageEvidenceDto | null
}

/** Mirrors Mnemo.Host/Contracts/MindmapTransferDto.cs MindmapTransferImportDto. */
export interface MindmapTransferImportDto {
  uploadIds: string[]
  conflictPolicy: ConflictPolicy
  /** The map folder the import lands in. Null or absent means the top level. */
  targetFolderId?: string | null
}

/** Mirrors Mnemo.Host/Contracts/MindmapTransferDto.cs MindmapTransferImportResultDto. */
export interface MindmapTransferImportResultDto {
  succeededFiles: number
  failedFiles: number
  importedMaps: number
  warnings: TransferWarningDto[]
  errors: string[]
}

/** Mirrors Mnemo.Host/Contracts/MindmapTransferDto.cs MindmapTransferExportDto. */
export interface MindmapTransferExportDto {
  formatId: string
  mapIds: string[]
  folderIds?: string[]
}

// --- Notes -----------------------------------------------------------------

/** Mirrors Mnemo.Host/Contracts/NoteDto.cs NoteSummaryDto. Dates are ISO 8601 strings. */
export interface NoteSummaryDto {
  id: string
  /** Short, corpus-unique note id. This is the one that crosses the tool boundary; `id` is internal. */
  sid: string
  /** Monotonic revision. Send it back as `baseVer` to commit content; it is how a stale write is caught. */
  ver: number
  title: string
  folderId: string | null
  parentNoteId: string | null
  order: number
  isFavorite: boolean
  createdAt: string
  modifiedAt: string
  /** Optional page emoji shown over the title and in the tree; null for the neutral mark. */
  emoji: string | null
  /**
   * Optional cover token: a preset banner, or `asset:{assetId}` for an image the user
   * uploaded. Null for no cover, and an unrecognised token reads as no cover too.
   */
  cover: string | null
  /**
   * How a custom cover is framed: opaque JSON of `{x,y,w,h,aspect}`, parsed with
   * `parseCoverCrop` from `@/notes/workspace/cover-upload`. Null draws the cover
   * uncropped, and a preset ignores this field entirely.
   */
  coverCrop: string | null
  /** Page tags, plain labels; the chip colour is derived from the label. */
  tags: string[]
}

/**
 * Mirrors Mnemo.Host/Contracts/NoteDto.cs NoteDto.
 *
 * `blocks` is the stored block JSON exactly as the editor persisted it, so it is
 * typed as unknown here on purpose: the wire shape has legacy variants that only
 * the notes model knows how to read. Run it through `parseBlocks` from
 * `@/notes/model/wire` rather than reaching into it. Null means a note written
 * before the block editor existed, which has only `content`.
 */
export interface NoteDto extends NoteSummaryDto {
  content: string
  blocks: unknown[] | null
}

/** Mirrors Mnemo.Host/Contracts/NoteDto.cs CreateNoteDto. */
export interface CreateNoteDto {
  title?: string | null
  folderId?: string | null
  parentNoteId?: string | null
}

/**
 * Mirrors Mnemo.Host/Contracts/NoteDto.cs CommitNoteContentDto, the only shape that
 * writes note content.
 *
 * `baseVer` is the version the editor started from. The write lands only if the note is
 * still on it; otherwise the server answers 409 with the version it actually holds and the
 * client rebases. `requestId` must be stable across retries of the *same* edit and fresh
 * for a new one, replaying an id is read as "this already landed", not as a second edit.
 */
export interface CommitNoteContentDto {
  baseVer: number
  requestId: string
  blocks: unknown[]
}

/** Mirrors Mnemo.Host/Contracts/NoteDto.cs NoteCommitResultDto. */
export interface NoteCommitResultDto {
  outcome: "Applied" | "AlreadyApplied" | "Stale" | "NotFound"
  /** The note's version after the call, the new one when applied, the current one when stale. */
  ver: number
}

/**
 * Mirrors Mnemo.Host/Contracts/NoteDto.cs UpdateNoteMetadataDto. A full replace of
 * everything a client may set about a note; there is no content field because
 * content is never written this way.
 */
export interface UpdateNoteMetadataDto {
  title: string
  folderId: string | null
  parentNoteId: string | null
  order: number
  isFavorite: boolean
  emoji: string | null
  /** A preset token or `asset:{assetId}`; see NoteSummaryDto.cover. */
  cover: string | null
  /** See NoteSummaryDto.coverCrop. */
  coverCrop: string | null
  /** Omitted keeps the stored tags. A list replaces them. */
  tags?: string[]
}

/** Mirrors Mnemo.Host/Contracts/NoteAssetDto.cs. The id is what an image block stores in `path`. */
export interface NoteAssetDto {
  assetId: string
  displayName: string
  sizeBytes: number
}

/** Mirrors Mnemo.Host/Contracts/NoteAssetDto.cs NoteAssetSessionDto. */
export interface NoteAssetSessionDto {
  sessionId: string
}

/** Mirrors Mnemo.Host/Contracts/NoteDto.cs NoteFolderDto. */
export interface NoteFolderDto {
  id: string
  name: string
  parentId: string | null
  order: number
}

/** Mirrors Mnemo.Host/Contracts/NoteDto.cs SaveNoteFolderDto. */
export interface SaveNoteFolderDto {
  name: string
  parentId: string | null
  order: number
}

/**
 * Mirrors Mnemo.Host/Contracts/OverviewLayoutDto.cs. The saved overview board, and the same
 * shape on the way back in: a save replaces the whole board, so there is no field a client can
 * read but not set.
 *
 * `schemaVersion` is echoed, not authored. The host re-stamps it on every save, so sending a
 * stale number cannot downgrade the stored row.
 */
export interface OverviewLayoutDto {
  schemaVersion: number
  /** Always "default" until multiple board profiles ship. */
  profileId: string
  widgets: WidgetInstanceDto[]
}

/**
 * Mirrors Mnemo.Host/Contracts/OverviewLayoutDto.cs WidgetInstanceDto. One widget on the board.
 *
 * `column`/`row` of -1 mean unassigned, not invalid: that is what a freshly added widget carries
 * until the layout engine places it, and the host stores the coordinates it lands on.
 */
export interface WidgetInstanceDto {
  /** GUID string. Identity of this placement, and the key its settings hang off. */
  instanceId: string
  widgetId: string
  size: WidgetSizeDto
  column: number
  row: number
  /** Serialization tiebreak and narrow-breakpoint flow order; the host re-derives it on save. */
  order: number
  /** String-encoded, culture-invariant. Only the owning widget knows how to read a value back. */
  settings: Record<string, string>
}

/** Mirrors Mnemo.Host/Contracts/OverviewLayoutDto.cs WidgetSizeDto. Grid units, not pixels. */
export interface WidgetSizeDto {
  columns: number
  rows: number
}

/**
 * Mirrors Mnemo.Host/Contracts/StatRecordDto.cs. One statistics record, identified by its
 * namespace/kind/key triple.
 */
export interface StatRecordDto {
  ns: string
  kind: string
  key: string
  /** ISO 8601. */
  updatedAt: string
  fields: Record<string, StatValueDto>
}

/**
 * Mirrors Mnemo.Host/Contracts/StatRecordDto.cs StatValueDto's type tag, one for one with the
 * StatValueType enum. Not renamed to anything friendlier: a reader decides whether a field is
 * safe to read by comparing against this, so a different spelling silently reads as absent.
 */
export type StatValueKind = "boolean" | "integer" | "decimal" | "string" | "dateTime"

/**
 * Mirrors Mnemo.Host/Contracts/StatRecordDto.cs StatValueDto.
 *
 * The value is a string so that neither the tag nor the precision is lost in JSON: a count past
 * 2^53 survives, and the reader reproduces the desktop's rule of checking the type before reading
 * rather than inferring one from what JSON happened to encode.
 */
export interface StatValueDto {
  type: StatValueKind
  value: string
}

/**
 * Mirrors Mnemo.Host/Contracts/StudyDayDto.cs. The boundary every day-keyed statistic is written
 * under, so a reader asks for the row the host wrote rather than the one a UTC date would name.
 */
export interface StudyDayDto {
  /** The local hour a day rolls over at, 0 to 23. */
  dayStartHour: number
  /** The day key now falls under, `yyyy-MM-dd`. */
  today: string
}

/** Mirrors Mnemo.Host/Contracts/SearchDto.cs SearchWire.ResultType's wire tokens. */
export type SearchResultType =
  | "deck"
  | "flashcard"
  | "note"
  | "mindmap"
  | "setting"
  | "navigation"
  | "deck-card-summary"

/**
 * Mirrors Mnemo.Host/Contracts/SearchDto.cs SearchFlashcardMetadataDto. A card's deck context
 * on a flashcard search hit.
 */
export interface SearchFlashcardMetadataDto {
  deckId: string | null
  deckTitle: string | null
  frontText: string | null
  backText: string | null
  tags: string[]
}

/**
 * Mirrors Mnemo.Host/Contracts/SearchDto.cs SearchResultItemDto. One search hit; a client builds
 * the navigation target from `type` (deck/note/setting on `id`, flashcard on `flashcard.deckId`
 * plus `id`, deck-card-summary on `groupId`, navigation straight to `href`).
 */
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
  /** The library folder of a note or map hit, null at the root and on other kinds. */
  folderId: string | null
  /** The deck of a card hit. */
  deckId: string | null
  /** When a note or map hit last changed, an ISO UTC instant. */
  modifiedAt: string | null
}

/** Mirrors Mnemo.Host/Contracts/SearchDto.cs SearchResultGroupDto. One provider's results. */
export interface SearchResultGroupDto {
  groupKey: string
  groupDisplayName: string
  groupOrder: number
  resultType: SearchResultType
  items: SearchResultItemDto[]
  totalMatched: number
  hasMore: boolean
}

/**
 * Mirrors Mnemo.Host/Contracts/SearchDto.cs GlobalSearchResponseDto, the GET /api/search
 * response: a flat best-matches list plus the full groups it was drawn from.
 */
export interface GlobalSearchResponseDto {
  bestMatches: SearchResultItemDto[]
  groups: SearchResultGroupDto[]
}
