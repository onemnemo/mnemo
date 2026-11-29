import type { EditorView } from 'prosemirror-view';

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// The figure hugs its picture so the width is measured on its parent instead.
export function imageColumnWidth(figure: HTMLElement | null): number {
  const column = figure?.parentElement ?? null;
  if (column === null) return 0;
  const outer = column.getBoundingClientRect().width;
  if (outer <= 0) return 0;
  const style = getComputedStyle(column);
  const inset =
    px(style.paddingLeft) + px(style.paddingRight) + px(style.borderLeftWidth) + px(style.borderRightWidth);
  return Math.max(0, outer - inset);
}

export function imageColumnWidthAt(view: EditorView, pos: number): number {
  const dom = view.nodeDOM(pos);
  return dom instanceof HTMLElement ? imageColumnWidth(dom) : 0;
}
