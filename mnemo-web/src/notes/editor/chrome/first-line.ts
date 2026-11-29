import { boxLine, type FirstLine } from './chrome-row';

function firstText(el: Element): Text | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text && node.data.replace(/[\u200b\ufeff]/g, '').length > 0) return node;
  }
  return null;
}

function lineOf(line: Element): FirstLine {
  const text = firstText(line);
  if (text) {
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 1);
    const box = range.getClientRects()[0];
    if (box && box.height > 0) return { top: box.top, height: box.height };
  }
  const rect = line.getBoundingClientRect();
  const lineHeight = Number.parseFloat(getComputedStyle(line).lineHeight);
  return { top: rect.top, height: Number.isFinite(lineHeight) ? Math.min(lineHeight, rect.height || lineHeight) : rect.height };
}

/** A table's own line and each row hold nothing so they are skipped. */
function drawnLine(scope: Element): Element | null {
  for (const line of scope.querySelectorAll('[data-line]')) if (line.getBoundingClientRect().height > 0) return line;
  return null;
}

export function firstLineBox(dom: HTMLElement): FirstLine {
  const rect = dom.getBoundingClientRect();
  if (dom.matches('[data-two-column]')) return boxLine(rect);
  const header = dom.matches('.notes-code') ? dom.querySelector('.notes-code-chrome') : null;
  if (header) {
    const box = header.getBoundingClientRect();
    if (box.height > 0) return { top: box.top, height: box.height };
  }
  if (dom.matches('.notes-code')) {
    const code = dom.querySelector('[data-code-line]');
    if (code) return lineOf(code);
  }
  if (dom.matches('.notes-equation-block')) {
    const drawn = dom.querySelector('.katex-display, .katex');
    if (drawn) return boxLine(drawn.getBoundingClientRect());
  }
  if (dom.matches('figure[data-image]')) {
    // The caption is a line of its own. The picture comes first.
    const media = dom.querySelector('.notes-image-media');
    return boxLine((media ?? dom).getBoundingClientRect());
  }
  const scope = dom.matches('.notes-table') ? (dom.querySelector('[data-table-cell]') ?? dom) : dom;
  const line = drawnLine(scope);
  return line ? lineOf(line) : boxLine(rect);
}

/** The table row handle sits beside its frame. A row at the page margin must stay clear of it. */
const TABLE_HANDLE_RESERVE = 12;

/** None in a later column where the row is already over the gap. */
export function rowReserve(dom: HTMLElement): number {
  if (!dom.matches('.notes-table')) return 0;
  let previous = dom.parentElement?.closest('[data-column]')?.previousElementSibling ?? null;
  while (previous) {
    if (previous.matches('[data-column]')) return 0;
    previous = previous.previousElementSibling;
  }
  return TABLE_HANDLE_RESERVE;
}
