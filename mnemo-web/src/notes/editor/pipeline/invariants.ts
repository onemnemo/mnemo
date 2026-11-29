import { Plugin, PluginKey, type Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import type { InvariantContext } from '../registry/types';
import { isHistoryRestore } from '../history';

export interface DocRange {
  readonly from: number;
  readonly to: number;
}

const pipelineKey = new PluginKey('notes-invariant-pipeline');

export function changedRanges(transactions: readonly Transaction[]): DocRange[] {
  const ranges: DocRange[] = [];
  transactions.forEach((tr, ti) => {
    tr.mapping.maps.forEach((map, mi) => {
      map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
        let from = newStart;
        let to = newEnd;
        for (let i = mi + 1; i < tr.mapping.maps.length; i++) {
          from = tr.mapping.maps[i].map(from, -1);
          to = tr.mapping.maps[i].map(to, 1);
        }
        for (let j = ti + 1; j < transactions.length; j++) {
          from = transactions[j].mapping.map(from, -1);
          to = transactions[j].mapping.map(to, 1);
        }
        ranges.push({ from, to });
      });
    });
  });
  return mergeRanges(ranges);
}

function mergeRanges(ranges: DocRange[]): DocRange[] {
  if (ranges.length < 2) return ranges;
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  const out: DocRange[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1];
    const next = sorted[i];
    if (next.from <= last.to) {
      if (next.to > last.to) out[out.length - 1] = { from: last.from, to: next.to };
    } else {
      out.push({ ...next });
    }
  }
  return out;
}

function openEnds(ranges: readonly DocRange[], doc: PMNode): DocRange[] {
  return ranges.map((range) => ({
    from: Math.max(0, range.from - 1),
    to: Math.min(doc.content.size, range.to + 1),
  }));
}

// Ancestors count so a changed child still reaches its container.
function touchesNodeType(doc: PMNode, ranges: readonly DocRange[], nodeName: string): boolean {
  for (const range of ranges) {
    const from = Math.max(0, range.from);
    const to = Math.min(doc.content.size, range.to);
    if (from > to) continue;
    let found = false;
    doc.nodesBetween(from, to, (node) => {
      if (found) return false;
      if (node.type.name === nodeName) {
        found = true;
        return false;
      }
      return true;
    });
    if (found) return true;
  }
  return false;
}

export function invariantPipeline(registry: BlockRegistry): Plugin {
  const invariants = registry.invariants;

  return new Plugin({
    key: pipelineKey,
    appendTransaction(transactions, _oldState, newState) {
      if (invariants.length === 0) return null;
      if (!transactions.some((tr) => tr.docChanged)) return null;
      // Skip a cycle caused only by this plugin's own transaction.
      if (transactions.every((tr) => tr.getMeta(pipelineKey) === true)) return null;
      // An undo restores a document that was already valid.
      if (transactions.some(isHistoryRestore)) return null;

      const ranges = openEnds(changedRanges(transactions), newState.doc);
      if (ranges.length === 0) return null;

      const tr = newState.tr;
      for (const invariant of invariants) {
        if (!touchesNodeType(newState.doc, ranges, invariant.nodeName)) continue;
        const ctx: InvariantContext = {
          state: newState,
          transactions,
          changedRanges: ranges,
          tr,
        };
        invariant.apply(ctx);
      }

      // Tag the transaction only when steps were added. An addMark over marked content adds none.
      if (!tr.docChanged) return null;
      tr.setMeta(pipelineKey, true);
      return tr;
    },
  });
}
