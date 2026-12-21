import type {
  AttributeSpec,
  Mark,
  MarkSpec,
  MarkType,
  Node as PMNode,
  NodeSpec,
  NodeType,
} from 'prosemirror-model';
import type { ComponentType } from 'react';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import type { EditorView, ViewMutationRecord } from 'prosemirror-view';
import type { IconName } from '@/components/icon/icon-registry';
import type { Block, BlockType, TextStyle } from '../../model/types';
import type { BlockRegistry } from './build';
import type { PortalRegistry } from '../view/portal-registry';

export type Dispatch = (tr: Transaction) => void;

// Replace meta rather than mutate it because the default object is shared.
export const commonBlockAttrs = {
  id: { default: '' },
  sid: { default: '' },
  order: { default: 0 },
  meta: { default: {} as Record<string, unknown> },
} satisfies Record<string, AttributeSpec>;

export const commonBlockAttrNames: readonly string[] = Object.keys(commonBlockAttrs);

// No caption kind because an image caption is stored twice and find would get two hits.
export type AiSegmentKind = 'prose' | 'code' | 'equation' | 'imageAlt';

export interface AiSegment {
  readonly kind: AiSegmentKind;
  readonly text: string;
  readonly offset: number;
}

export interface BlockProjection {
  plainText(node: PMNode): string;
  aiSegments(node: PMNode): readonly AiSegment[];
  positionOf(node: PMNode, offset: number): number;
}

export interface SerializeContext {
  toChild(block: Block): PMNode;
  fromChild(node: PMNode): Block;
}

export interface MdContext {
  readonly depth: number;
  serializeChildren(node: PMNode): string;
  serializeInline(node: PMNode): string;
  escapeText(text: string): string;
  readonly emptyParagraph: 'nbsp' | 'blank';
  readonly listNumber: number;
}

export interface MdToken {
  readonly type: string;
  readonly content: string;
  readonly attrs?: Readonly<Record<string, unknown>>;
  readonly children?: readonly MdToken[];
}

export interface EstimateContext {
  readonly availableWidth: number;
  estimateChild(node: PMNode): number;
}

export type AssetFault = 'missing' | 'unavailable';

export interface EditorServices {
  resolveNoteTitle(noteId: string): string | undefined;
  resolveNoteEmoji?(noteId: string): string | undefined;
  isDatabasePage?(noteId: string): boolean;
  readonly notes?: NoteReferenceServices;
  readonly databases?: DatabaseReadServices;
  /** Makes databases for the slash rows. Only an editor that takes edits has it. */
  readonly databaseCreation?: DatabaseCreateServices;
  /** Deletes and copies databases with their blocks. Only an editor that takes edits has it. */
  readonly databaseBlocks?: DatabaseBlockServices;
  assetUrl(path: string): string | null;
  assetFault(path: string): Promise<AssetFault>;
  uploadAsset(file: File): Promise<string>;
  readonly portals?: PortalRegistry;
  readonly registry?: BlockRegistry;
}

// Needed because resolveNoteTitle alone cannot tell a deleted note from one not yet loaded.
export interface NoteReferenceServices {
  isLoaded(): boolean;
  subscribe(listener: () => void): () => void;
  createChild(): Promise<string>;
  // Warms a linked note before a click. A resting pointer warms its data and a press warms its code too.
  warmOnHover?(noteId: () => string | null): LinkWarm;
}

export interface LinkWarm {
  enter(): void;
  leave(): void;
  press(): void;
  dispose(): void;
}

/** A database as a block draws it. */
export interface DatabaseSnapshot {
  readonly id: string;
  /** An inline database's own title, or the note title of a page database. Empty when unnamed. */
  readonly title: string;
  readonly placement: 'inline' | 'page' | (string & {});
  /** The views in the order the database stores them. A view that could not be read is left out. */
  readonly views: readonly DatabaseViewSummary[];
}

/** One view of a database as a block draws it. */
export interface DatabaseViewSummary {
  readonly id: string;
  /** Empty for a view nobody has named. */
  readonly name: string;
  /** The stored layout, or an empty string when it could not be read. A newer build may add layouts. */
  readonly layout: string;
}

/** One row of a database as a block draws it. */
export interface DatabaseRowSummary {
  readonly noteId: string;
  /** Empty for a row nobody has named. */
  readonly title: string;
}

/** What a database block draws with. */
export interface DatabaseReadServices {
  /** The database, or null when this device has no such database. Rejects when the read failed. */
  get(databaseId: string): Promise<DatabaseSnapshot | null>;
  /** The first `limit` rows in order and how many rows the database has in all. */
  firstRows(
    databaseId: string,
    limit: number,
  ): Promise<{ readonly rows: readonly DatabaseRowSummary[]; readonly total: number }>;
  /**
   * Calls back when a database may have changed or notices may have been missed, and when a note
   * `isShown` accepts was renamed or trashed. Returns the unsubscribe.
   */
  subscribe(listener: () => void, isShown: (noteId: string) => boolean): () => void;
  /**
   * Draws a database in full. Without it the block draws only the loading, missing and error lines and
   * a table of the Name column, which is what a test or a preview gets.
   */
  readonly View?: ComponentType<{ databaseId: string; editable: boolean }>;
}

/** Makes databases from the open note. A refusal is shown to the user and then rejects. */
export interface DatabaseCreateServices {
  /** Makes an inline database held by the open note and resolves to its id. */
  createInline(): Promise<string>;
  /** Makes a database page under the open note and resolves to that new note's id. */
  createPage(): Promise<string>;
}

/** The blocks a delete took out of a note, for as long as the delete can be undone. */
export interface DeletedDatabaseBlocks {
  /** Returns the blocks to the note. False when the note is closed. */
  putBack(): boolean;
  /** Whether the block of this database is in the note again, by an undo or a paste. */
  isBack(databaseId: string): boolean;
}

/** What the app does with a database when its last block is deleted, or its block is duplicated or pasted. */
export interface DatabaseBlockServices {
  /**
   * Asks for confirmation before a delete. Resolves true without asking when the databases are empty or belong to
   * another note.
   */
  confirmDelete(databaseIds: readonly string[]): Promise<boolean>;
  /** Saves the open note, moves the databases it no longer shows to Trash and offers to undo that. */
  moveToTrash(databaseIds: readonly string[], blocks: DeletedDatabaseBlocks): Promise<void>;
  /**
   * Called when the note shows a database it did not hold, restored from Trash or cut from another note. Saving
   * the note moves the database here.
   */
  returned(): Promise<void>;
  /**
   * Which of the databases are shown by a note other than the open one. A failure is shown to the user and then
   * rejects.
   */
  shownElsewhere(databaseIds: readonly string[]): Promise<ReadonlySet<string>>;
  /**
   * Copies the databases and their rows into the open note. A database that no longer exists keeps its id. A
   * failure is shown to the user and then rejects.
   */
  copy(databaseIds: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

// A write under view.dom outside a transaction makes ProseMirror rebuild nearby NodeViews.
export interface BlockShellHost {
  readonly mode: 'realized' | 'shelled';
  requestMode(mode: 'realized' | 'shelled'): void;
  destroy(): void;
}

export interface RealizedBlockViewArgs<TAttrs> {
  readonly node: PMNode;
  readonly view: EditorView;
  // Returns undefined once the node is gone from the document.
  readonly getPos: () => number | undefined;
  readonly attrs: TAttrs;
  readonly host: BlockShellHost;
  readonly services: EditorServices;
}

export interface RealizedBlockView {
  readonly dom: HTMLElement;
  readonly contentDOM?: HTMLElement | null;
  update?(node: PMNode): boolean;
  // Selection records must return false or the caret stops working inside the content.
  ignoreMutation?(mutation: ViewMutationRecord): boolean;
  stopEvent?(event: Event): boolean;
  destroy?(): void;
}

export type RealizedBlockViewFactory<TAttrs> = (
  args: RealizedBlockViewArgs<TAttrs>,
) => RealizedBlockView;

export type SlashGroup = 'text' | 'insert';

export interface SlashContribution {
  readonly label: string;
  readonly description: string;
  readonly icon: IconName;
  readonly hint?: string;
  readonly keywords?: readonly string[];
  /** Translation keys of other names for the block. A search in the UI language finds the block by these too. */
  readonly aliasKeys?: readonly string[];
  readonly group: SlashGroup;
  /** Whether the row is offered. Asked each time a menu builds its rows. Absent means always. */
  available?(services: EditorServices | undefined): boolean;
  // Async is allowed because Page must await child note creation before committing.
  insert(state: EditorState, dispatch: Dispatch, context?: SlashInsertContext): void | Promise<void>;
}

// Reads currentState after an await since the document may have changed.
export interface SlashInsertContext {
  readonly services: EditorServices;
  readonly currentState: () => EditorState;
}

export interface CommandContribution {
  readonly id: string;
  readonly command: Command;
  readonly label: string;
  readonly icon?: IconName;
  isAvailable?(state: EditorState): boolean;
  readonly keys?: readonly string[];
}

export interface InputTriggerContribution {
  readonly id: string;
  // Must end with $ and must not have the g or y flag because lastIndex would persist.
  readonly match: RegExp;
  handler(
    state: EditorState,
    match: RegExpMatchArray,
    from: number,
    to: number,
  ): Transaction | null;
}

export interface InvariantContext {
  readonly state: EditorState;
  readonly transactions: readonly Transaction[];
  readonly changedRanges: readonly { readonly from: number; readonly to: number }[];
  readonly tr: Transaction;
}

export interface InvariantContribution {
  readonly id: string;
  // Invariants that retrigger each other must be ordered so the pipeline converges.
  readonly order: number;
  // Must read only what changedRanges covers because a whole document scan slows every block type.
  apply(ctx: InvariantContext): Transaction | null;
}

export interface BlockModule<TAttrs extends Record<string, unknown> = Record<string, never>> {
  readonly nodeName: string;

  readonly wireTypes: readonly BlockType[];

  readonly node: NodeSpec;

  // Declared as a method so its parameters check bivariantly and modules can share one array type.
  realizedView?(args: RealizedBlockViewArgs<TAttrs>): RealizedBlockView;

  wireTypeOf(node: PMNode): BlockType;

  readonly serialize: {
    toNode(block: Block, schema: BlockSchema, ctx: SerializeContext): PMNode;
    fromNode(node: PMNode, ctx: SerializeContext): Block;
    toMarkdown(node: PMNode, ctx: MdContext): string;
    fromMarkdown?(token: MdToken, schema: BlockSchema): PMNode | null;
  };

  readonly project: BlockProjection;

  // Must not touch the DOM because one getBoundingClientRect here forces layout on every invalidation.
  estimateHeight(node: PMNode, ctx: EstimateContext): number;

  readonly slash?: readonly SlashContribution[];
  readonly commands?: readonly CommandContribution[];
  readonly inputTriggers?: readonly InputTriggerContribution[];
  readonly invariants?: readonly InvariantContribution[];
}

export type AnyBlockModule = BlockModule<Record<string, unknown>>;

export interface InlineModule {
  readonly nodeName: string;
  readonly spanKind: 'equation' | 'fraction';
  readonly node: NodeSpec;
  // The marks flag governs permitted content only so an atom still keeps its style marks.
  readonly serialize: {
    toNode(span: unknown, schema: BlockSchema): PMNode;
    fromNode(node: PMNode): unknown;
  };
  projectText(node: PMNode): string;
  realizedView?(args: RealizedBlockViewArgs<Record<string, unknown>>): RealizedBlockView;
}

export interface BlockSchema {
  nodes: Record<string, NodeType>;
  marks: Record<string, MarkType>;
  // NodeType create throws on a text type so inline content needs this.
  text(text: string, marks?: readonly Mark[] | null): PMNode;
}

export interface MarkModule<K extends keyof TextStyle = keyof TextStyle> {
  readonly markName: string;
  readonly mark: MarkSpec;
  readonly styleKey: K;
  toAttrs?(value: TextStyle[K]): Record<string, unknown> | null;
  fromAttrs?(attrs: Record<string, unknown>): TextStyle[K];
  readonly markdown?: { readonly open: string; readonly close: string };
}

export type AnyMarkModule = MarkModule<keyof TextStyle>;
