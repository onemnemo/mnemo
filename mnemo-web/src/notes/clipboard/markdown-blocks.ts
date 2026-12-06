// Any heading or code fence or pipe table makes the text a markdown document.

import { parseCodeFenceInfo } from '../model/code-fence-info';
import { endsWithBreakMarker } from '../model/hard-break';
import { indexHtmlTags, oneParagraphSpans, parseInlineMarkdown } from '../model/markdown';
import { plainSpan } from '../model/spans';
import { TABLE_COL_W } from '../editor/table/model';
import { withListStart } from '../editor/blocks/list-start';
import { isTextSpan, type Block, type BlockPayload, type BlockType, type InlineSpan } from '../model/types';
import {
  EMPTY_PARAGRAPH,
  HEADING_SIGNAL,
  SETEXT_H1,
  THEMATIC_BREAK,
  appendSoftBreak,
  FenceIndex,
  closesFence,
  escapeBlockStart,
  opensBlock,
  opensPlainBlock,
  startsAsProse,
  separatesBlocksWithBlankLines,
} from './markdown-lines';
import { readPipeTable } from './markdown-table';

const PAGE_REF = /^\[\[page:([^\]]*)\]\]\s*$/;
// The space after the marker stops *emphasis* reading as a list.
const STAR_BULLET = /^(?:\*|\+)\s+(.*)$/;
const NUMBERED = /^(\d{1,9})[.)]\s/;
const IMAGE = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/;
const CALLOUT_HEAD = /^>\s*\[!([A-Za-z]+)(?:\s+([^\]]+))?\][+-]?\s?(.*)$/;
const WARN_TONES = new Set(['warn', 'warning', 'caution', 'danger']);
const NOTE_GLYPH = '💡';
const WARN_GLYPH = '⚠️';

export const MAX_BLOCKS = 10_000;

const MAX_PARAGRAPH_LINES = 1_000;

export const MAX_TABLE_COLUMNS = 64;

type Reading = 'lines' | 'markdown' | 'plain';

// A tab counts as four columns in CommonMark.
function indentWidth(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === ' ') width += 1;
    else if (ch === '\t') width += 4;
    else break;
  }
  return width;
}

const trimStart = (line: string): string => line.replace(/^\s+/, '');

function hasDocumentSignal(lines: readonly string[], fences: FenceIndex, bodyStart: number): boolean {
  for (let j = 0; j < lines.length; j++) {
    const trimmed = trimStart(lines[j]);
    const atBlockStart = j === 0 || j === bodyStart || lines[j - 1].trim() === '';
    if (atBlockStart && HEADING_SIGNAL.test(trimmed)) return true;
    if (fences.openedAt(lines, j)) return true;
    if (readPipeTable(lines, j)) return true;
  }
  return false;
}

function frontMatter(lines: readonly string[], start: number): { body: string; next: number } | null {
  if (lines[start]?.trim() !== '---') return null;
  for (let j = start + 1; j < lines.length; j++) {
    const bare = lines[j].trim();
    if (bare === '---' || bare === '...') {
      const body = lines.slice(start + 1, j);
      return body.some((l) => /^[A-Za-z0-9_-]+\s*:/.test(l)) ? { body: body.join('\n'), next: j + 1 } : null;
    }
    if (bare === '') return null;
  }
  return null;
}

function showsNothing(spans: readonly InlineSpan[]): boolean {
  return spans.every((span) => isTextSpan(span) && span.text.trim() === '');
}

function htmlText(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]*>/g, '')
    .trim();
}

export function parseMarkdownToBlocks(markdown: string): Block[] {
  if (markdown.trim() === '') return [];

  const lines = markdown.split(/\r\n|\r|\n/);
  const fences = new FenceIndex(lines);
  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  const matter = frontMatter(lines, start);
  const reading: Reading = !separatesBlocksWithBlankLines(lines, fences)
    ? 'lines'
    : hasDocumentSignal(lines, fences, matter?.next ?? 0)
      ? 'markdown'
      : 'plain';
  const out: Block[] = [];
  const open: { indent: number; item: Block }[] = [];
  const runs = new Map<number, number>();
  let count = 0;
  let i = 0;

  const tags = indexHtmlTags(markdown);
  const inline = (text: string): InlineSpan[] => (reading === 'plain' ? [plainSpan(text)] : parseInlineMarkdown(text, tags));

  const place = (block: Block, container: Block[]): void => {
    block.order = container.length;
    container.push(block);
    count += 1;
  };
  const emit = (type: BlockType, spans: readonly InlineSpan[], payload: BlockPayload): void => {
    open.length = 0;
    runs.clear();
    place(makeBlock(type, spans, payload), out);
  };
  const emitItem = (
    type: BlockType,
    spans: readonly InlineSpan[],
    payload: BlockPayload,
    indent: number,
    number?: number,
  ): void => {
    while (open.length > 0 && open[open.length - 1].indent >= indent) open.pop();
    for (const depth of [...runs.keys()]) if (depth > indent) runs.delete(depth);
    if (number === undefined) runs.delete(indent);
    else runs.set(indent, number);
    const item = makeBlock(type, spans, payload);
    const parent = open.length > 0 ? open[open.length - 1].item : null;
    const container = parent ? (parent.children ??= []) : out;
    // Only the number that opens a run means anything in CommonMark.
    if (number !== undefined && container[container.length - 1]?.type !== 'NumberedList') {
      item.meta = withListStart(item.meta, number);
    }
    place(item, container);
    open.push({ indent, item });
  };

  // Outside a markdown document only a one or the next number of a run opens a list.
  const numberOpens = (n: number, indent: number): boolean =>
    reading === 'markdown' || n <= 1 || runs.get(indent) === n - 1;

  const emitTable = (rows: readonly string[][]): number => {
    const width = Math.min(
      MAX_TABLE_COLUMNS,
      rows.reduce((widest, cells) => Math.max(widest, cells.length), 0),
    );
    const taken = Math.max(0, Math.min(rows.length, Math.floor((MAX_BLOCKS - count - 1) / (width + 1))));
    if (taken === 0) return 0;
    open.length = 0;
    runs.clear();
    const table = makeBlock('Table', [plainSpan('')], {
      kind: 'table',
      columnWidths: Array.from({ length: width }, () => TABLE_COL_W),
      headerRows: Array.from({ length: taken }, (_, index) => index === 0),
      headerColumns: Array.from({ length: width }, () => false),
      fullWidth: false,
    });
    table.children = [];
    for (const cells of rows.slice(0, taken)) {
      const row = makeBlock('TableRow', [plainSpan('')], { kind: 'empty' });
      row.children = [];
      for (let column = 0; column < width; column++) {
        // The escaped pipe reads back as the separator the joined cells had.
        const text = column === width - 1 && cells.length > width ? cells.slice(column).join(' \\| ') : cells[column];
        const cell = makeBlock('TableCell', parseInlineMarkdown(text ?? '', tags), { kind: 'tableCell', fill: '' });
        place(cell, row.children);
      }
      place(row, table.children);
    }
    place(table, out);
    return taken;
  };

  const withContinuation = (text: string, index: number): { text: string; next: number } => {
    let next = index + 1;
    // Only the last line is checked and the parts joined once so a long run stays linear.
    let tail = text;
    const parts = [text];
    while (
      reading !== 'plain' &&
      next < lines.length &&
      next - index < MAX_PARAGRAPH_LINES &&
      endsWithBreakMarker(tail)
    ) {
      tail = escapeBlockStart(lines[next]);
      parts.push('\n', tail);
      next += 1;
    }
    return { text: parts.length === 1 ? text : parts.join(''), next };
  };

  const takesNextLine = (last: number, numberedIndent: number | undefined): boolean =>
    last + 1 < lines.length &&
    lines[last].trim() !== '' &&
    readPipeTable(lines, last + 1) === null &&
    !opensBlock(
      lines,
      last + 1,
      fences,
      numberedIndent !== undefined && indentWidth(lines[last + 1]) <= numberedIndent,
    );

  // A line that is not prose stays its own block.
  const paragraph = (
    text: string,
    index: number,
    numberedIndent?: number,
  ): { text: string; next: number; spans?: InlineSpan[] } => {
    const single = withContinuation(text, index);
    if (reading !== 'markdown' || !takesNextLine(single.next - 1, numberedIndent)) return single;
    if (!startsAsProse(single.text)) return single;

    const pieces = [single.text];
    let last = single.next - 1;
    while (last + 1 - index < MAX_PARAGRAPH_LINES && takesNextLine(last, numberedIndent)) {
      last += 1;
      const [kept, added] = appendSoftBreak(pieces[pieces.length - 1], lines[last]);
      pieces[pieces.length - 1] = kept;
      const folded = withContinuation(added, last);
      pieces.push(folded.text);
      last = folded.next - 1;
    }
    const joined = pieces.join('');
    const spans = oneParagraphSpans(joined, tags);
    return spans ? { text: joined, next: last + 1, spans } : single;
  };

  const plainRun = (index: number, keeps: (line: string) => boolean): { text: string; next: number } => {
    let next = index + 1;
    while (
      next < lines.length &&
      keeps(lines[next]) &&
      !opensPlainBlock(lines, next, fences, (n) => numberOpens(n, indentWidth(lines[next])))
    ) {
      next += 1;
    }
    return { text: lines.slice(index, next).join('\n'), next };
  };

  const numberedDepth = (indent: number, numbered: boolean): number | undefined => {
    if (numbered) return indent;
    for (let k = open.length - 1; k >= 0; k--) {
      if (open[k].indent < indent && open[k].item.type === 'NumberedList') return open[k].indent;
    }
    return undefined;
  };

  const itemBody = (
    text: string,
    index: number,
    indent: number,
    numbered: boolean,
  ): { text: string; next: number; spans?: InlineSpan[] } => {
    if (reading === 'markdown') return paragraph(trimStart(text), index, numberedDepth(indent, numbered));
    if (reading === 'lines') return withContinuation(text.trim(), index);
    const run = plainRun(index, (line) => indentWidth(line) > indent);
    const rest = run.text.split('\n').slice(1).map(trimStart);
    return { text: [text.trim(), ...rest].join('\n'), next: run.next };
  };

  const quoteRun = (first: string): string => {
    const quoted = [first];
    i++;
    while (i < lines.length) {
      const next = trimStart(lines[i]);
      if (CALLOUT_HEAD.test(next) || !next.startsWith('>')) break;
      quoted.push(unquote(next));
      i++;
    }
    // Lines are escaped where a parser would start a block. Each line then stays in the quote.
    return reading === 'plain' ? quoted.join('\n') : quoted.map((line) => escapeBlockStart(line)).join('\n');
  };

  if (matter) {
    emit('Code', [plainSpan(matter.body)], { kind: 'code', language: 'yaml', source: matter.body });
    i = matter.next;
  }

  while (i < lines.length) {
    if (count >= MAX_BLOCKS) {
      emit('Text', [plainSpan(lines.slice(i).join('\n'))], { kind: 'empty' });
      break;
    }

    const line = lines[i];
    const indent = indentWidth(line);
    const trimmed = trimStart(line);
    const bare = line.trim();

    if (bare === '') {
      i++;
      continue;
    }

    if (THEMATIC_BREAK.test(bare)) {
      emit('Divider', [plainSpan('')], { kind: 'empty' });
      i++;
      continue;
    }

    const page = PAGE_REF.exec(trimmed);
    if (page) {
      emit('Page', [plainSpan('')], { kind: 'page', referenceNoteId: page[1].trim() });
      i++;
      continue;
    }

    // An opener with no closer is text. It must not swallow the rest of the paste.
    if (
      (trimmed === '$$' && fences.mathCloses(i)) ||
      (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 2)
    ) {
      if (trimmed === '$$') {
        const body: string[] = [];
        i++;
        while (i < lines.length) {
          if (trimStart(lines[i]) === '$$') {
            i++;
            break;
          }
          body.push(lines[i]);
          i++;
        }
        emit('Equation', [plainSpan('')], { kind: 'equation', latex: body.join('\n').trim() });
      } else {
        emit('Equation', [plainSpan('')], { kind: 'equation', latex: trimmed.slice(2, -2).trim() });
        i++;
      }
      continue;
    }

    const fence = fences.openedAt(lines, i);
    if (fence) {
      const { head, caption } = parseCodeFenceInfo(fence.info);
      const language = head.split(/\s+/)[0] ?? '';
      const isSketch = fence.info.toLowerCase() === 'sketch' || fence.info.toLowerCase() === 'mnemo-sketch';
      const body: string[] = [];
      i++;
      while (i < lines.length) {
        if (closesFence(lines[i], fence)) {
          i++;
          break;
        }
        body.push(lines[i]);
        i++;
      }
      const source = body.join('\n');
      if (isSketch) {
        emit('Sketch', [plainSpan(source)], { kind: 'sketch', width: 0, align: 'left' });
      } else {
        emit('Code', [plainSpan(source)], { kind: 'code', language, source, ...(caption ? { caption } : {}) });
      }
      continue;
    }

    const heading = reading === 'plain' ? null : headingOf(trimmed);
    if (heading) {
      const body = withContinuation(heading.content, i);
      emit(heading.type, parseInlineMarkdown(body.text, tags), { kind: 'empty' });
      i = body.next;
      continue;
    }

    const checklist = /^-\s*\[\s*([xX]?)\s*\]\s*/.exec(trimmed);
    if (checklist) {
      const body = itemBody(trimmed.slice(checklist[0].length), i, indent, false);
      const checked = checklist[1] !== '';
      emitItem('Checklist', body.spans ?? inline(body.text), { kind: 'checklist', checked }, indent);
      i = body.next;
      continue;
    }

    const bullet = trimmed.startsWith('- ') ? trimmed.slice(2) : STAR_BULLET.exec(trimmed)?.[1];
    if (bullet !== undefined) {
      const body = itemBody(bullet, i, indent, false);
      emitItem('BulletList', body.spans ?? inline(body.text), { kind: 'empty' }, indent);
      i = body.next;
      continue;
    }

    // Probed before the quote since a callout is a quote whose first token is its head.
    const callout = CALLOUT_HEAD.exec(trimmed);
    if (callout) {
      const text = quoteRun(trimStart(callout[3]));
      const named = callout[1].toLowerCase();
      const tone = WARN_TONES.has(named) ? 'warn' : named;
      emit('Callout', inline(text), {
        kind: 'callout',
        emoji: callout[2]?.trim() || (tone === 'warn' ? WARN_GLYPH : NOTE_GLYPH),
        tone,
      });
      continue;
    }

    if (trimmed.startsWith('>')) {
      emit('Quote', inline(quoteRun(unquote(trimmed))), { kind: 'empty' });
      continue;
    }

    const numbered = NUMBERED.exec(trimmed);
    if (numbered && numberOpens(Number(numbered[1]), indent)) {
      const body = itemBody(trimmed.slice(numbered[0].length), i, indent, true);
      emitItem('NumberedList', body.spans ?? inline(body.text), { kind: 'empty' }, indent, Number(numbered[1]));
      i = body.next;
      continue;
    }

    const image = IMAGE.exec(trimmed);
    if (image) {
      const path = unescapeImageTarget(image[2].trim());
      const alt = unescapeImageAlt(image[1]);
      // Markdown has no way to spell a crop. The reference therefore arrives whole.
      emit('Image', [plainSpan(alt)], { kind: 'image', path, alt, width: 0, align: 'left', crop: null });
      i++;
      continue;
    }

    const table = readPipeTable(lines, i);
    if (table) {
      const taken = emitTable(table.rows);
      if (taken < table.rows.length) {
        const resume = taken === 0 ? i : i + 1 + taken;
        emit('Text', [plainSpan(lines.slice(resume).join('\n'))], { kind: 'empty' });
        break;
      }
      i = table.next;
      continue;
    }

    if (bare === EMPTY_PARAGRAPH || bare === `\\${EMPTY_PARAGRAPH}`) {
      emit('Text', [plainSpan(bare === EMPTY_PARAGRAPH ? '' : EMPTY_PARAGRAPH)], { kind: 'empty' });
      i++;
      continue;
    }

    if (reading === 'plain') {
      const body = plainRun(i, (next) => next.trim() !== '');
      emit('Text', [plainSpan(body.text)], { kind: 'empty' });
      i = body.next;
      continue;
    }

    // A pipe row stays on its own line.
    const body: { text: string; next: number; spans?: InlineSpan[] } = trimmed.startsWith('|')
      ? withContinuation(line, i)
      : paragraph(line, i);
    if (reading === 'markdown' && body.next < lines.length && SETEXT_H1.test(lines[body.next].trim())) {
      emit('Heading1', parseInlineMarkdown(body.text.trim(), tags), { kind: 'empty' });
      i = body.next + 1;
      continue;
    }
    i = body.next;
    // A number that did not open a list is plain text. The parser must not read it as a marker.
    const spans = numbered
      ? parseInlineMarkdown(escapeBlockStart(body.text), tags)
      : (body.spans ?? parseInlineMarkdown(body.text, tags));
    if (!showsNothing(spans)) {
      emit('Text', spans, { kind: 'empty' });
      continue;
    }
    const kept = htmlText(body.text);
    if (kept !== '') emit('Text', [plainSpan(kept)], { kind: 'empty' });
  }

  return out;
}

function unquote(trimmed: string): string {
  return trimmed.slice(1).replace(/^ /, '');
}

const HEADINGS: readonly { readonly fence: string; readonly type: BlockType }[] = [
  { fence: '#### ', type: 'Heading4' },
  { fence: '### ', type: 'Heading3' },
  { fence: '## ', type: 'Heading2' },
  { fence: '# ', type: 'Heading1' },
];

function headingOf(trimmed: string): { type: BlockType; content: string } | null {
  for (const { fence, type } of HEADINGS) {
    if (trimmed.startsWith(fence)) return { type, content: trimmed.slice(fence.length).trim() };
  }
  return null;
}

function makeBlock(type: BlockType, spans: readonly InlineSpan[], payload: BlockPayload): Block {
  return { id: '', sid: '', type, spans: [...spans], payload, meta: {}, order: 0, children: null };
}

/** Angle brackets around a target are stripped to match the host reader. */
function unescapeImageTarget(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('<') && trimmed.endsWith('>')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function unescapeImageAlt(alt: string): string {
  return alt.replaceAll('\\]', ']').replaceAll('\\\\', '\\');
}
