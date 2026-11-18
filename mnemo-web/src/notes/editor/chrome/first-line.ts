import { boxLine, type FirstLine } from './chrome-row';

/** The first line of a block as drawn, so the gutter row can be centred on it. */
/** The first text node under `el` that holds something to draw, or null for an empty line. */
function firstText(el: Element): Text | null {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text && node.data.replace(/[\u200b\ufeff]/g, '').length > 0) return node;
  }
  return null;
}

/** One line element's first line: its first drawn character, or the element's own top for an empty one. */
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

/** The first line element that takes up room. A table's own and each row's hold nothing and are not drawn. */
function drawnLine(scope: Element): Element | null {
  const first = scope.querySelector('[data-line]');
  if (first && first.getBoundingClientRect().height > 0) return first;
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
    // The caption below the picture is a line of its own, but the picture is the block's first.
    const media = dom.querySelector('.notes-image-media');
    return boxLine((media ?? dom).getBoundingClientRect());
  }
  const scope = dom.matches('.notes-table') ? (dom.querySelector('[data-table-cell]') ?? dom) : dom;
  const line = drawnLine(scope);
  return line ? lineOf(line) : boxLine(rect);
}

/** A table draws its own row handle beside its frame, which a row at the page margin stays clear of. */
const TABLE_HANDLE_RESERVE = 12;

/** Extra room the row leaves beside a block. None in a later column, where the row is already over the gap. */
export function rowReserve(dom: HTMLElement): number {
  if (!dom.matches('.notes-table')) return 0;
  let previous = dom.parentElement?.closest('[data-column]')?.previousElementSibling ?? null;
  while (previous) {
    if (previous.matches('[data-column]')) return 0;
    previous = previous.previousElementSibling;
  }
  return TABLE_HANDLE_RESERVE;
}
