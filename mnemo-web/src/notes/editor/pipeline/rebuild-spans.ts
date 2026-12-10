import type { Transaction } from 'prosemirror-state';
import { AttrStep, DocAttrStep } from 'prosemirror-transform';
import type { Node as PMNode } from 'prosemirror-model';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { changedRanges, type DocRange } from './invariants';

// A block that only abuts a change counts too since a join can leave it holding new content.
// Three plugins ask for the same transaction, so the answer is kept per transaction.
const spansByTr = new WeakMap<Transaction, { doc: PMNode; spans: DocRange[] }>();

export function spansToRebuild(doc: PMNode, tr: Transaction): DocRange[] {
  const cached = spansByTr.get(tr);
  if (cached && cached.doc === doc) return cached.spans;
  const spans = computeSpans(doc, tr);
  spansByTr.set(tr, { doc, spans });
  return spans;
}

function computeSpans(doc: PMNode, tr: Transaction): DocRange[] {
  const ranges = changedRanges([tr]);
  const spans: { from: number; to: number }[] = [];
  const size = doc.content.size;
  for (const range of ranges) {
    const from = Math.min(Math.max(range.from, 0), size);
    let { index, offset } = doc.childAfter(from);
    // findIndex gives the block after a boundary, and the block ending there abuts the change.
    if (offset === from && index > 0) {
      index -= 1;
      offset -= doc.child(index).nodeSize;
    }
    for (; index < doc.childCount && offset <= range.to; index++) {
      const end = offset + doc.child(index).nodeSize;
      const previous = spans[spans.length - 1];
      if (previous && end <= previous.to) {
        offset = end;
        continue;
      }
      if (previous && previous.to >= offset) previous.to = end;
      else spans.push({ from: offset, to: end });
      offset = end;
    }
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
