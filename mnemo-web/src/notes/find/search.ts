// Search the projection because content-visibility skips off-screen blocks in the DOM.

import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../editor/registry/build';
import {
  documentPositionOf,
  projectDocument,
  type DocumentProjection,
} from '../editor/projection/document';
import type { AiSegmentKind } from '../editor/registry/types';

export interface FindOptions {
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
}

export interface LocalRange {
  readonly start: number;
  readonly length: number;
}

export interface FindMatch {
  readonly sid: string;
  readonly kind: AiSegmentKind;
  readonly blockPos: number;
  readonly backing: 'text' | 'attr';
  readonly from: number;
  readonly to: number;
  readonly localRange: LocalRange;
  readonly exactText: string;
}

export interface FindResult extends FindMatch {
  readonly noteSid: string;
  readonly ver: number;
}

const projectionCache = new WeakMap<PMNode, DocumentProjection>();

export function projectionOf(doc: PMNode, registry: BlockRegistry): DocumentProjection {
  const cached = projectionCache.get(doc);
  if (cached) return cached;
  const projection = projectDocument(doc, registry);
  projectionCache.set(doc, projection);
  return projection;
}

function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}_]/u.test(ch);
}

// Mirrors the desktop IsWholeWordBoundary.
function isWholeWordBoundary(text: string, start: number, length: number): boolean {
  const before = start > 0 ? text[start - 1] : '';
  const after = start + length < text.length ? text[start + length] : '';
  return !(before !== '' && isWordChar(before)) && !(after !== '' && isWordChar(after));
}

// Lowercasing the whole text can change its length and shift offsets.
function indexOfInsensitive(text: string, query: string, from: number): number {
  const n = text.length;
  const m = query.length;
  for (let i = from; i <= n - m; i++) {
    let matched = true;
    for (let j = 0; j < m; j++) {
      const a = text[i + j];
      const b = query[j];
      if (a !== b && a.toLowerCase() !== b.toLowerCase()) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function* matchOffsets(text: string, query: string, options: FindOptions): Generator<number> {
  if (text.length === 0 || query.length === 0) return;

  let start = 0;
  while (start <= text.length - query.length) {
    const idx = options.caseSensitive
      ? text.indexOf(query, start)
      : indexOfInsensitive(text, query, start);
    if (idx < 0) return;
    if (!options.wholeWord || isWholeWordBoundary(text, idx, query.length)) yield idx;
    // Advance past each match so matches never overlap.
    start = idx + Math.max(query.length, 1);
  }
}

// Each segment is scanned alone so a match never spans blocks.
export function searchDocument(
  projection: DocumentProjection,
  query: string,
  options: FindOptions,
  doc: PMNode,
): FindMatch[] {
  const matches: FindMatch[] = [];
  if (query.length === 0) return matches;

  const blockByPos = new Map(projection.blocks.map((block) => [block.pos, block]));

  for (const segment of projection.segments) {
    // Block equation LaTeX is not in the projected text. It is attribute-backed.
    const textBacked = projection.text.startsWith(segment.text, segment.docOffset);

    for (const offset of matchOffsets(segment.text, query, options)) {
      const exactText = segment.text.slice(offset, offset + query.length);
      const localRange: LocalRange = { start: offset, length: query.length };

      if (textBacked) {
        const globalStart = segment.docOffset + offset;
        const from = documentPositionOf(projection, globalStart);
        const to = documentPositionOf(projection, globalStart + query.length);
        if (from === null || to === null) continue;
        // A match touching an inline atom has no editable text so it is dropped.
        if (from >= to) continue;
        // Reading from the block avoids a scan of the top-level blocks for every match.
        const block = blockByPos.get(segment.blockPos);
        const inside = block !== undefined && from > block.pos && to < block.pos + block.node.nodeSize;
        const found = inside ? block.node.textBetween(from - block.pos - 1, to - block.pos - 1) : doc.textBetween(from, to);
        if (found !== exactText) continue;
        matches.push({
          sid: segment.sid,
          kind: segment.kind,
          blockPos: segment.blockPos,
          backing: 'text',
          from,
          to,
          localRange,
          exactText,
        });
      } else {
        const block = blockByPos.get(segment.blockPos);
        if (!block) continue;
        matches.push({
          sid: segment.sid,
          kind: segment.kind,
          blockPos: segment.blockPos,
          backing: 'attr',
          from: segment.blockPos,
          to: segment.blockPos + block.node.nodeSize,
          localRange,
          exactText,
        });
      }
    }
  }

  return matches;
}

export function withIdentity(
  matches: readonly FindMatch[],
  identity: { readonly noteSid: string; readonly ver: number },
): FindResult[] {
  return matches.map((match) => ({ ...match, noteSid: identity.noteSid, ver: identity.ver }));
}

// Local edits do not move ver so replace checks the exact text itself.
export function dropStale(results: readonly FindResult[], currentVer: number): FindResult[] {
  return results.filter((result) => result.ver === currentVer);
}
