import { readCrop } from './image-crop';
import { normalizeSpans, plainSpan } from './spans';
import {
  allBlockTypes,
  defaultTextStyle,
  type Block,
  type BlockPayload,
  type BlockType,
  type InlineSpan,
  type TextStyle,
} from './types';

type Json = Record<string, unknown>;

// The .NET converter matches names case-insensitively and saved files rely on it.
function prop(obj: Json, name: string): unknown {
  if (name in obj) return obj[name];
  const lowered = name.toLowerCase();
  for (const key of Object.keys(obj)) {
    if (key.toLowerCase() === lowered) return obj[key];
  }
  return undefined;
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown): boolean {
  return value === true;
}

function numbers(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item));
}

function bools(value: unknown): boolean[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => item === true);
}

function tableHeaders(value: Json): { headerRows: boolean[]; headerColumns: boolean[] } {
  const rows = prop(value, 'headerRows');
  const cols = prop(value, 'headerColumns');
  return {
    headerRows: rows === undefined ? (bool(prop(value, 'headerRow')) ? [true] : []) : bools(rows),
    headerColumns: cols === undefined ? (bool(prop(value, 'headerCol')) ? [true] : []) : bools(cols),
  };
}

function isJson(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Unknown types are kept so the mapper can refuse the note rather than save over it.
function parseBlockType(value: unknown): BlockType {
  if (typeof value === 'string' && value.length > 0) {
    const match = allBlockTypes.find((t) => t.toLowerCase() === value.toLowerCase());
    return match ?? (value as BlockType);
  }
  // Older files stored the enum ordinal.
  if (typeof value === 'number' && allBlockTypes[value] !== undefined) return allBlockTypes[value];
  return 'Text';
}

// Older builds wrote these backgrounds instead of the highlight flag.
const legacyHighlightColors = new Set(['#ffd7aa', '#5b3717', '#ffff00']);

// The differential fixture uses the span parser, so this runs here instead.
function promoteLegacyHighlight(spans: InlineSpan[]): InlineSpan[] {
  return spans.map((span) => {
    const bg = span.style.backgroundColor;
    if (span.style.highlight || bg === null || !legacyHighlightColors.has(bg.toLowerCase())) {
      return span;
    }
    return { ...span, style: { ...span.style, highlight: true, backgroundColor: null } };
  });
}

function parseTextStyle(value: unknown): TextStyle {
  if (!isJson(value)) return { ...defaultTextStyle };
  return {
    bold: bool(prop(value, 'bold')),
    italic: bool(prop(value, 'italic')),
    underline: bool(prop(value, 'underline')),
    strikethrough: bool(prop(value, 'strikethrough')),
    code: bool(prop(value, 'code')),
    highlight: bool(prop(value, 'highlight')),
    backgroundColor: str(prop(value, 'backgroundColor')) || null,
    foregroundColor: str(prop(value, 'foregroundColor')) || null,
    linkUrl: str(prop(value, 'linkUrl')) || null,
    suppressAutoLink: bool(prop(value, 'suppressAutoLink')),
    subscript: bool(prop(value, 'subscript')),
    superscript: bool(prop(value, 'superscript')),
  };
}

function parseSpan(value: Json): InlineSpan {
  const style = parseTextStyle(prop(value, 'style'));
  const kind = str(prop(value, 'kind')).toLowerCase();

  if (kind === 'fraction') {
    const denominator = num(prop(value, 'denominator'), 1);
    return {
      kind: 'fraction',
      numerator: num(prop(value, 'numerator')),
      // A zero or negative denominator is clamped to 1.
      denominator: denominator > 0 ? denominator : 1,
      style,
    };
  }

  // Some early files omit kind for equations.
  const looksLikeEquation =
    kind === 'equation' ||
    (kind !== 'text' && prop(value, 'latex') !== undefined && prop(value, 'text') === undefined);

  if (looksLikeEquation) {
    return { kind: 'equation', latex: str(prop(value, 'latex')), style };
  }
  return { kind: 'text', text: str(prop(value, 'text')), style };
}

export function parseSpans(value: unknown): InlineSpan[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isJson).map(parseSpan);
}

function parsePayload(value: unknown): BlockPayload {
  if (!isJson(value)) return { kind: 'empty' };
  switch (str(prop(value, 'kind')).toLowerCase()) {
    case 'equation':
      return { kind: 'equation', latex: str(prop(value, 'latex')) };
    case 'image':
      return {
        kind: 'image',
        path: str(prop(value, 'path')),
        alt: str(prop(value, 'alt')),
        width: num(prop(value, 'width')),
        align: str(prop(value, 'align'), 'left'),
        // Kept last so serialized bytes match the C# writer.
        crop: readCrop(prop(value, 'crop')),
      };
    case 'code':
      return {
        kind: 'code',
        language: str(prop(value, 'language'), 'csharp'),
        source: str(prop(value, 'source')),
        wrap: bool(prop(value, 'wrap')),
        numbers: bool(prop(value, 'numbers')),
        caption: str(prop(value, 'caption')),
      };
    case 'checklist':
      return { kind: 'checklist', checked: bool(prop(value, 'checked')) };
    case 'twocolumn':
      return { kind: 'twoColumn', splitRatio: num(prop(value, 'splitRatio'), 0.5) };
    case 'page':
      return {
        kind: 'page',
        referenceNoteId: str(prop(value, 'referenceNoteId')) || str(prop(value, 'reference_note_id')),
      };
    case 'database':
      return { kind: 'database', databaseId: str(prop(value, 'databaseId')) };
    case 'sketch':
      return { kind: 'sketch', width: num(prop(value, 'width')), align: str(prop(value, 'align'), 'left') };
    case 'callout':
      return { kind: 'callout', emoji: str(prop(value, 'emoji')), tone: str(prop(value, 'tone'), 'note') };
    case 'table':
      return {
        kind: 'table',
        columnWidths: numbers(prop(value, 'columnWidths')),
        ...tableHeaders(value),
        fullWidth: bool(prop(value, 'fullWidth')),
      };
    case 'tablecell':
      return { kind: 'tableCell', fill: str(prop(value, 'fill')) };
    default: {
      // Unknown payload kinds are kept so the note is not overwritten.
      const kind = str(prop(value, 'kind'));
      return kind === '' ? { kind: 'empty' } : unknownPayload(kind);
    }
  }
}

function unknownPayload(kind: string): BlockPayload {
  return { kind } as BlockPayload;
}

// Applied only on the legacy meta path.
function normalizeSplitRatio(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0 || raw >= 1) return 0.5;
  return Math.min(0.9, Math.max(0.1, raw));
}

function payloadFromLegacyMeta(type: BlockType, meta: Json, legacyContent: string | null): BlockPayload {
  switch (type) {
    case 'Equation':
      return { kind: 'equation', latex: str(prop(meta, 'equationLatex')) };
    case 'Code':
      // Display fields stay absent since this shape never stored them.
      return { kind: 'code', language: str(prop(meta, 'language')), source: legacyContent ?? '' };
    case 'Image':
      return {
        kind: 'image',
        path: str(prop(meta, 'imagePath')),
        alt: str(prop(meta, 'imageAlt')),
        width: num(prop(meta, 'imageWidth')),
        align: str(prop(meta, 'imageAlign'), 'left'),
        crop: null,
      };
    case 'Checklist':
      return { kind: 'checklist', checked: bool(prop(meta, 'checked')) };
    case 'TwoColumn':
      return { kind: 'twoColumn', splitRatio: normalizeSplitRatio(num(prop(meta, 'columnSplitRatio'))) };
    case 'Page':
      return { kind: 'page', referenceNoteId: str(prop(meta, 'reference_note_id')) };
    default:
      return { kind: 'empty' };
  }
}

export function parseBlock(value: unknown): Block {
  const raw: Json = isJson(value) ? value : {};

  const type = parseBlockType(prop(raw, 'type'));
  const metaValue = prop(raw, 'meta');
  const meta: Json = isJson(metaValue) ? { ...metaValue } : {};
  const contentValue = prop(raw, 'content');
  const legacyContent = typeof contentValue === 'string' ? contentValue : null;

  const payloadValue = prop(raw, 'payload');
  const payload =
    payloadValue !== undefined ? parsePayload(payloadValue) : payloadFromLegacyMeta(type, meta, legacyContent);

  // A present spans array is used even when empty so a cleared block stays empty.
  const spansValue = prop(raw, 'spans');
  let spans = parseSpans(spansValue);
  if (spans.length === 0 && !Array.isArray(spansValue)) {
    const runs = prop(raw, 'inlineRuns');
    if (Array.isArray(runs)) spans = parseSpans(runs);
    else if (legacyContent !== null) spans = [plainSpan(legacyContent)];
  }

  // Code blocks need spans to be editable.
  if (type === 'Code' && payload.kind === 'code' && payload.source.length > 0) {
    // Blank means the displayed text is blank as in C#.
    const displayed = spans
      .map((s) => (s.kind === 'text' ? s.text : s.kind === 'equation' ? s.latex : 'x'))
      .join('');
    if (displayed.trim().length === 0) spans = [plainSpan(payload.source)];
  }

  // Equation, page and database blocks render entirely from their payload;
  // carrying stale spans would put an editable caret inside content nothing
  // reads.
  if (type === 'Equation' || type === 'Page' || type === 'Database') spans = [plainSpan('')];

  const children = prop(raw, 'children');

  return {
    id: str(prop(raw, 'id')) || crypto.randomUUID(),
    // Not minted here since only the server can check uniqueness within the note.
    sid: str(prop(raw, 'sid')),
    type,
    spans: normalizeSpans(promoteLegacyHighlight(spans)),
    payload,
    meta,
    order: num(prop(raw, 'order')),
    children: Array.isArray(children) ? children.map(parseBlock) : null,
  };
}

export function parseBlocks(value: unknown): Block[] {
  return Array.isArray(value) ? value.map(parseBlock) : [];
}

function serializeStyle(style: TextStyle): Json {
  const out: Json = {
    bold: style.bold,
    italic: style.italic,
    underline: style.underline,
    strikethrough: style.strikethrough,
    code: style.code,
    highlight: style.highlight,
  };
  if (style.backgroundColor !== null) out.backgroundColor = style.backgroundColor;
  if (style.foregroundColor !== null) out.foregroundColor = style.foregroundColor;
  if (style.linkUrl !== null) out.linkUrl = style.linkUrl;
  out.suppressAutoLink = style.suppressAutoLink;
  if (style.subscript) out.subscript = true;
  if (style.superscript) out.superscript = true;
  return out;
}

// Placeholders from the old Avalonia editor. Seeing one in saved text is always a bug.
const sentinelChars = /[￼￹￺￻]/;

function assertNoSentinels(text: string): void {
  if (import.meta.env.DEV && sentinelChars.test(text)) {
    // Logs rather than throws since a paste can hold U+FFFC and throwing would block the save.
    console.error(
      'persisting a text span containing an inline placeholder character ' +
        '(U+FFFC/U+FFF9-FFFB). Expected from a paste; if it came from the mapper, ' +
        'an atom was flattened into text.',
      { text },
    );
  }
}

function serializeSpan(span: InlineSpan): Json {
  switch (span.kind) {
    case 'text':
      assertNoSentinels(span.text);
      return { kind: 'text', text: span.text, style: serializeStyle(span.style) };
    case 'equation':
      return { kind: 'equation', latex: span.latex, style: serializeStyle(span.style) };
    case 'fraction':
      return {
        kind: 'fraction',
        numerator: span.numerator,
        denominator: span.denominator,
        style: serializeStyle(span.style),
      };
  }
}

// Writing these keys too would store each value twice.
const shadowMetaKeys: Partial<Record<BlockType, readonly string[]>> = {
  TwoColumn: ['columnSplitRatio'],
  Page: ['reference_note_id'],
  Image: ['imagePath', 'imageAlt', 'imageWidth', 'imageAlign'],
};

function serializeMeta(block: Block): Json {
  const shadowed = shadowMetaKeys[block.type];
  if (!shadowed) return block.meta;
  const meta: Json = { ...block.meta };
  for (const key of shadowed) delete meta[key];
  return meta;
}

// Image is not backfilled since the reader builds its payload from meta.
function backfillPayload(block: Block): BlockPayload {
  if (block.payload.kind !== 'empty') return block.payload;
  if (block.type === 'TwoColumn') {
    return {
      kind: 'twoColumn',
      splitRatio: normalizeSplitRatio(num(prop(block.meta as Json, 'columnSplitRatio'))),
    };
  }
  if (block.type === 'Page') {
    return { kind: 'page', referenceNoteId: str(prop(block.meta as Json, 'reference_note_id')) };
  }
  return block.payload;
}

// Earlier versions never wrote a null crop so it is dropped.
function serializePayload(payload: BlockPayload): Json {
  const out: Json = { ...payload };
  if (payload.kind === 'image' && payload.crop === null) delete out.crop;
  return out;
}

export function serializeBlock(block: Block): Json {
  const out: Json = {
    id: block.id,
    type: block.type,
    spans: block.spans.map(serializeSpan),
    payload: serializePayload(backfillPayload(block)),
    meta: serializeMeta(block),
    order: block.order,
  };
  // Written only once assigned so an unmigrated note gains no empty sid.
  if (block.sid !== '') out.sid = block.sid;
  if (block.children !== null && block.children.length > 0) {
    out.children = block.children.map(serializeBlock);
  }
  return out;
}

// A block is immutable once built, so it is serialized once however many saves send it.
const serialized = new WeakMap<Block, Json>();
const serializedText = new WeakMap<object, string>();

export function serializeBlocks(blocks: readonly Block[]): Json[] {
  return blocks.map((block) => {
    let json = serialized.get(block);
    if (json === undefined) {
      json = serializeBlock(block);
      serialized.set(block, json);
    }
    return json;
  });
}

/** JSON text of an array that serializeBlocks returned, reusing the text of blocks seen before. */
export function blocksJsonText(blocks: readonly unknown[]): string {
  const parts = new Array<string>(blocks.length);
  for (let i = 0; i < blocks.length; i++) {
    const json = blocks[i];
    if (typeof json !== 'object' || json === null) {
      parts[i] = JSON.stringify(json);
      continue;
    }
    let text = serializedText.get(json);
    if (text === undefined) {
      text = JSON.stringify(json);
      serializedText.set(json, text);
    }
    parts[i] = text;
  }
  return `[${parts.join(',')}]`;
}
