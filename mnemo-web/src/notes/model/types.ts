import type { ImageCrop } from '../../components/ui/image-editor/geometry';

export type BlockType =
  | 'Text'
  | 'Heading1'
  | 'Heading2'
  | 'Heading3'
  | 'Heading4'
  | 'BulletList'
  | 'NumberedList'
  | 'Checklist'
  | 'Quote'
  | 'Code'
  | 'Divider'
  | 'Image'
  | 'ColumnGroup'
  | 'TwoColumn'
  | 'Equation'
  | 'Page'
  | 'Sketch'
  | 'Callout'
  | 'Table'
  | 'TableRow'
  | 'TableCell'
  | 'Database';

// Declaration order matters since wire.ts reads ordinals by position.
const blockTypeMembers = {
  Text: true, Heading1: true, Heading2: true, Heading3: true, Heading4: true,
  BulletList: true, NumberedList: true, Checklist: true, Quote: true,
  Code: true, Divider: true, Image: true, ColumnGroup: true, TwoColumn: true,
  Equation: true, Page: true, Sketch: true, Callout: true,
  Table: true, TableRow: true, TableCell: true, Database: true,
} satisfies Record<BlockType, true>;

export const allBlockTypes = Object.keys(blockTypeMembers) as readonly BlockType[];

export interface TextStyle {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  code: boolean;
  highlight: boolean;
  backgroundColor: string | null;
  foregroundColor: string | null;
  linkUrl: string | null;
  suppressAutoLink: boolean;
  subscript: boolean;
  superscript: boolean;
}

export const defaultTextStyle: Readonly<TextStyle> = Object.freeze({
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  code: false,
  highlight: false,
  backgroundColor: null,
  foregroundColor: null,
  linkUrl: null,
  suppressAutoLink: false,
  subscript: false,
  superscript: false,
});

export interface TextSpan {
  kind: 'text';
  text: string;
  style: TextStyle;
}

export interface EquationSpan {
  kind: 'equation';
  latex: string;
  style: TextStyle;
}

export interface FractionSpan {
  kind: 'fraction';
  numerator: number;
  denominator: number;
  style: TextStyle;
}

export type InlineSpan = TextSpan | EquationSpan | FractionSpan;

// Never stored in a TextSpan text.
export const equationAtomChar = '￼';
export const fractionAtomChar = '￹';

export type BlockPayload =
  | { kind: 'empty' }
  | { kind: 'equation'; latex: string }
  /** `crop` is nullable so every construction site must set it. */
  | { kind: 'image'; path: string; alt: string; width: number; align: string; crop: ImageCrop | null }
  // Optional so code blocks saved before these fields still read.
  | {
      kind: 'code';
      language: string;
      source: string;
      wrap?: boolean;
      numbers?: boolean;
      caption?: string;
    }
  | { kind: 'checklist'; checked: boolean }
  | { kind: 'twoColumn'; splitRatio: number }
  // The title is read from the referenced note and never copied.
  | { kind: 'page'; referenceNoteId: string }
  /** Names the database this block shows. The rows are stored with the database and not in the block. */
  | { kind: 'database'; databaseId: string }
  | { kind: 'sketch'; width: number; align: string }
  | { kind: 'callout'; emoji: string; tone: string }
  | {
      kind: 'table';
      columnWidths: number[];
      headerRows: boolean[];
      headerColumns: boolean[];
      fullWidth: boolean;
    }
  | { kind: 'tableCell'; fill: string };

export interface Block {
  id: string;
  // Empty means not yet assigned since only the server mints sids.
  sid: string;
  type: BlockType;
  spans: InlineSpan[];
  payload: BlockPayload;
  meta: Record<string, unknown>;
  order: number;
  children: Block[] | null;
}

export function isTextSpan(span: InlineSpan): span is TextSpan {
  return span.kind === 'text';
}

export function isAtomSpan(span: InlineSpan): span is EquationSpan | FractionSpan {
  return span.kind === 'equation' || span.kind === 'fraction';
}
