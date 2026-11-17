/** Title marks as CSS highlights, one set of ranges per title so several can share the two names. */

import type { ProofingTone } from './types';

const NAMES: Record<ProofingTone, string> = {
  error: 'mnemo-title-proof-error',
  unknown: 'mnemo-title-proof-unknown',
};
const TONES = ['error', 'unknown'] as const;

interface HighlightRegistry {
  set(name: string, value: unknown): void;
  delete(name: string): void;
}

const owned: Record<ProofingTone, Map<object, Range[]>> = { error: new Map(), unknown: new Map() };

function registry(): HighlightRegistry | null {
  if (typeof CSS === 'undefined' || typeof Highlight === 'undefined') return null;
  return ((CSS as { highlights?: HighlightRegistry }).highlights ?? null);
}

function publish(tone: ProofingTone): void {
  const target = registry();
  if (!target) return;
  const ranges = [...owned[tone].values()].flat();
  if (ranges.length === 0) target.delete(NAMES[tone]);
  else target.set(NAMES[tone], new Highlight(...ranges));
}

export function titleMarksSupported(): boolean {
  return registry() !== null;
}

/** Replaces what `owner` paints. An empty list, or a missing API, paints nothing. */
export function setTitleMarks(owner: object, byTone: Partial<Record<ProofingTone, Range[]>>): void {
  if (!registry()) return;
  for (const tone of TONES) {
    const ranges = byTone[tone] ?? [];
    if (ranges.length === 0 && !owned[tone].has(owner)) continue;
    if (ranges.length === 0) owned[tone].delete(owner);
    else owned[tone].set(owner, ranges);
    publish(tone);
  }
}

export function clearTitleMarks(owner: object): void {
  setTitleMarks(owner, {});
}

/** The range over `[start, end)` of the element's text, across however many text nodes hold it. */
export function textRange(root: HTMLElement, start: number, end: number): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  let startSet = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.nodeValue?.length ?? 0;
    if (!startSet && start <= offset + length) {
      range.setStart(node, start - offset);
      startSet = true;
    }
    if (startSet && end <= offset + length) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset += length;
  }
  return null;
}

/** The caret's offset into the element's text, or null when the selection is elsewhere or a range. */
export function caretOffset(root: HTMLElement): number | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) return null;
  const caret = selection.getRangeAt(0);
  if (!root.contains(caret.startContainer)) return null;
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(caret.startContainer, caret.startOffset);
  return before.toString().length;
}
