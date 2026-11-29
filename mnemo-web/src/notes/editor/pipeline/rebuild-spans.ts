import type { Transaction } from 'prosemirror-state';
import { AttrStep, DocAttrStep } from 'prosemirror-transform';
import type { Node as PMNode } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { changedRanges, type DocRange } from './invariants';

// A block that only abuts a change counts too since a join can leave it holding new content.
export function spansToRebuild(doc: PMNode, tr: Transaction): DocRange[] {
  const ranges = changedRanges([tr]);
  const furthest = ranges[ranges.length - 1];
  if (!furthest) return [];

  const spans: { from: number; to: number }[] = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount && offset <= furthest.to; i++) {
    const end = offset + doc.child(i).nodeSize;
    if (ranges.some((range) => end >= range.from && offset <= range.to)) {
      const previous = spans[spans.length - 1];
      if (previous && previous.to === offset) previous.to = end;
      else spans.push({ from: offset, to: end });
    }
    offset = end;
  }
  return spans;
}

// changedRanges cannot see such a change so a range-local plugin must rebuild from scratch.
export function hasAttributeStep(tr: Transaction): boolean {
  return tr.steps.some((step) => step instanceof AttrStep || step instanceof DocAttrStep);
}

// A decoration that only touches the span edge belongs to a neighbouring block.
export function staleIn(set: DecorationSet, span: DocRange): Decoration[] {
  return set.find(span.from, span.to).filter((deco) => deco.to > span.from && deco.from < span.to);
}
