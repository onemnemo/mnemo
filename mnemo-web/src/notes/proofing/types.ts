/**
 * The unit of a check is a segment since one block can hold several. Offsets are UTF-16 code units local to the segment.
 */

export type ProofingTone = 'error' | 'unknown';

/** Broken is listed but cannot be read so there is nothing to wait for. */
export type ProofingLanguageState = 'ready' | 'loading' | 'broken';

export type ProofingLanguageSource = 'system' | 'bundled' | 'imported';

export interface ProofingLanguage {
  readonly id: string;
  /** The host English name is printed when the runtime has no name for the language. */
  readonly name: string;
  readonly region: string;
  readonly state: ProofingLanguageState;
  readonly source: ProofingLanguageSource;
  readonly removable: boolean;
  /** Changes when a dictionary is imported or replaced so answers about the old one are not reused. */
  readonly revision: string;
}

export type NoteProofingMode = 'default' | 'custom' | 'off';

export interface NoteProofing {
  readonly mode: NoteProofingMode;
  readonly languages: readonly string[];
  readonly effective: readonly string[];
}

/** `languages` is required by `custom` alone. */
export interface NoteProofingChoice {
  readonly mode: NoteProofingMode;
  readonly languages?: readonly string[];
}

export interface ProofingStatus {
  readonly enabled: boolean;
  /** Resolved by the host and the only source of truth for it. */
  readonly active: readonly string[];
  readonly languages: readonly ProofingLanguage[];
  readonly personalWordCount: number;
  readonly note?: NoteProofing | null;
}

export interface ProofingFix {
  readonly label?: string;
  readonly replacement: string;
}

export interface ProofingIssue {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly kind: string;
  readonly tone: ProofingTone;
  readonly ruleId?: string;
  readonly titleKey?: string;
  readonly messageKey?: string;
  readonly fixes?: readonly ProofingFix[];
}

export interface ProofingParagraph {
  readonly id: string;
  readonly text: string;
}

export interface ProofingCheckRequest {
  /** A word is correct when any of these lists it. The host may only narrow this list. */
  readonly languages: readonly string[];
  readonly noteId: string | null;
  readonly paragraphs: readonly ProofingParagraph[];
}

export interface ProofingParagraphAnswer {
  readonly id: string;
  readonly issues: readonly ProofingIssue[];
}

export interface ProofingCheckResponse {
  readonly languages: readonly string[];
  readonly paragraphs: readonly ProofingParagraphAnswer[];
}

export interface ProofingSuggestRequest {
  readonly languages: readonly string[];
  readonly noteId?: string | null;
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly ruleId?: string;
}

export interface ProofingSuggestion {
  readonly replacement: string;
  readonly label?: string;
}

export interface ProofingSuggestResponse {
  readonly suggestions: readonly ProofingSuggestion[];
}

export interface PersonalWord {
  readonly word: string;
  readonly language: string | null;
  readonly addedAt: string;
}

export interface PersonalWords {
  readonly words: readonly PersonalWord[];
  /** Only an addition sets this. A caller can tell a stored word from one already present. */
  readonly outcome?: 'added' | 'alreadyPresent';
}

export interface NoteIgnores {
  readonly words: readonly string[];
}

export const MAX_PARAGRAPHS_PER_REQUEST = 200;
export const MAX_CHARACTERS_PER_REQUEST = 200_000;
