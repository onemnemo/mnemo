// A paste prefers the HTML because it keeps a cell's own line breaks.

import { DOMSerializer, type Node as PMNode } from 'prosemirror-model';

import { sanitizeExternalHtml } from './html-sanitize';

const TAB = '\t';

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function gridToTsv(grid: readonly (readonly string[])[]): string {
  return grid.map((row) => row.map((cell) => cell.replace(/\s*\n\s*/g, ' ')).join(TAB)).join('\n');
}

export function gridToHtml(grid: readonly (readonly string[])[]): string {
  const rows = grid
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell).replace(/\n/g, '<br>')}</td>`).join('')}</tr>`)
    .join('');
  return `<table><tbody>${rows}</tbody></table>`;
}

export function linesToHtml(lines: readonly (readonly PMNode[])[]): string {
  const rows = lines
    .map((row) => {
      const cells = row.map((line) => {
        const holder = document.createElement('div');
        holder.append(DOMSerializer.fromSchema(line.type.schema).serializeFragment(line.content));
        return `<td>${holder.innerHTML}</td>`;
      });
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');
  return `<table><tbody>${rows}</tbody></table>`;
}

export function isMultiCell(grid: readonly (readonly string[])[]): boolean {
  if (grid.length === 0) return false;
  return grid.length > 1 || grid[0].length > 1;
}

function cellText(cell: Element): string {
  cell.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  return (cell.textContent ?? '').replace(/ /g, ' ').trim();
}

// A layout table holding any of these tags is an article laid out in cells.
const CELL_STRUCTURE = 'h1, h2, h3, h4, h5, h6, ul, ol, blockquote, pre, table, hr, figure';

export function isDataTable(table: Element): boolean {
  return table.querySelector(CELL_STRUCTURE) === null;
}

const HAS_TABLE = /<table[\s>]/i;

// Sanitised first so a spreadsheet's meta and style do not count as content.
function parseHtmlTable(html: string): string[][] | null {
  const outcome = sanitizeExternalHtml(html);
  if ('tooLarge' in outcome) return null;

  const tables = outcome.fragment.querySelectorAll('table');
  if (tables.length !== 1) return null;
  const table = tables[0];
  if (!isDataTable(table) || hasTextOutside(outcome.fragment, table)) return null;

  const out: string[][] = [];
  table.querySelectorAll('tr').forEach((tr) => {
    const cells: string[] = [];
    tr.querySelectorAll('td, th').forEach((td) => cells.push(cellText(td)));
    if (cells.length > 0) out.push(cells);
  });
  return out.length > 0 ? out : null;
}

function hasTextOutside(fragment: DocumentFragment, table: Element): boolean {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!table.contains(node) && (node.nodeValue ?? '').trim() !== '') return true;
  }
  return false;
}

function parseTsv(text: string): string[][] {
  const rows = text.replace(/\r\n?/g, '\n').split('\n');
  if (rows.length > 1 && rows[rows.length - 1] === '') rows.pop();
  return rows.map((row) => row.split(TAB));
}

// Tab separated text alone is not promoted to a table.
export function parseClipboardGrid(data: DataTransfer): { grid: string[][]; fromHtml: boolean } | null {
  const html = data.getData('text/html');
  // HTML with prose around a table is not a grid because its tabs belong to the article.
  if (html && HAS_TABLE.test(html)) {
    const grid = parseHtmlTable(html);
    return grid ? { grid, fromHtml: true } : null;
  }
  const text = data.getData('text/plain');
  if (text && text.includes(TAB)) return { grid: parseTsv(text), fromHtml: false };
  return null;
}

export interface GridPayload {
  readonly text: string;
  readonly html: string;
}

// Tries the copy event first since it needs no permission and no DOM selection.
export async function writeGridToClipboard(payload: GridPayload): Promise<boolean> {
  if (writeThroughCopyEvent(payload)) return true;
  try {
    const clipboard = navigator.clipboard;
    if (clipboard?.write && typeof ClipboardItem !== 'undefined') {
      await clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([payload.text], { type: 'text/plain' }),
          'text/html': new Blob([payload.html], { type: 'text/html' }),
        }),
      ]);
      return true;
    }
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(payload.text);
    return true;
  } catch {
    return false;
  }
}

function writeThroughCopyEvent(payload: GridPayload): boolean {
  if (typeof document.execCommand !== 'function') return false;
  let written = false;
  const onCopy = (event: ClipboardEvent): void => {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.clipboardData.setData('text/plain', payload.text);
    event.clipboardData.setData('text/html', payload.html);
    written = true;
  };
  document.addEventListener('copy', onCopy, true);
  try {
    document.execCommand('copy');
  } catch {
  } finally {
    document.removeEventListener('copy', onCopy, true);
  }
  return written;
}
