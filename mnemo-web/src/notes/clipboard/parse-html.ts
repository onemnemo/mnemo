// A too-large result tells the caller to fall back to plain text.

import { DOMParser as PMDOMParser, type Schema, type Slice } from 'prosemirror-model';

import { sanitizeExternalHtml } from './html-sanitize';
import { restateLists } from './restate-lists';
import { emptyLine, INLINE_TAGS, markerDiv } from './restate-markup';
import { isDataTable } from './table-grid';
import { stripControlChars } from '../editor/pipeline/control-chars';

export type ExternalParse = { readonly slice: Slice } | 'too-large' | null;

export function parseExternalHtml(html: string, schema: Schema): ExternalParse {
  if (html.trim() === '') return null;

  const outcome = sanitizeExternalHtml(html);
  if ('tooLarge' in outcome) return 'too-large';

  // Strips run after parsing. The \f and \r characters separate a tag name from its attributes.
  stripControlCharsFromText(outcome.fragment);

  // Tables first. A list inside a cell is flattened into that cell's line.
  restateTables(outcome.fragment);
  restateLists(outcome.fragment);
  const slice = PMDOMParser.fromSchema(schema).parseSlice(outcome.fragment, {
    preserveWhitespace: false,
  });
  return slice.content.size === 0 ? null : { slice };
}

function stripControlCharsFromText(root: DocumentFragment): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    const clean = stripControlChars(text.data);
    if (clean !== text.data) text.data = clean;
  }
}

// Layout tables are left alone so their headings and lists reach the top level.
function restateTables(fragment: DocumentFragment): void {
  for (const table of Array.from(fragment.querySelectorAll('table'))) {
    if (!isDataTable(table)) continue;
    const rows = Array.from(table.querySelectorAll('tr'))
      .map((tr) => Array.from(tr.querySelectorAll('td, th')))
      .filter((cells) => cells.length > 0);
    if (rows.length > 0) table.replaceWith(restatedTable(rows));
  }
}

function restatedTable(rows: readonly Element[][]): HTMLElement {
  const table = markerDiv('data-table');
  table.append(emptyLine());
  for (const cells of rows) {
    const row = markerDiv('data-table-row');
    row.append(emptyLine());
    for (const cell of cells) row.append(restatedCell(cell));
    table.append(row);
  }
  return table;
}

function restatedCell(cell: Element): HTMLElement {
  const out = markerDiv('data-table-cell');
  const line = emptyLine();
  appendInline(line, cell);
  out.append(line);
  return out;
}

function appendInline(line: HTMLElement, source: Element): void {
  for (const child of Array.from(source.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      line.append(child);
      continue;
    }
    if (!(child instanceof Element)) continue;
    if (child.tagName === 'BR') {
      // The line keeps its whitespace. A break is then a real newline in it.
      line.append('\n');
    } else if (INLINE_TAGS.has(child.tagName)) {
      line.append(child);
    } else {
      if (line.childNodes.length > 0) line.append('\n');
      appendInline(line, child);
    }
  }
}
