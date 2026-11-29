/**
 * Each segment has its own position function so no answer walks the whole note. Inline code and inline atoms are blanked with spaces so offsets keep their place.
 */

import type { Node as PMNode } from 'prosemirror-model';
import { atomProjector, lineOf } from '../editor/blocks/shared';
import { projectDocument } from '../editor/projection/document';
import type { BlockRegistry } from '../editor/registry/build';

export interface CheckableSegment {
  readonly id: string;
  readonly sid: string;
  readonly segmentIndex: number;
  /** Inline code and inline atoms are blanked and the length is kept. */
  readonly text: string;
  readonly hash: string;
  positionAt(offset: number): number;
}

const CODE_MARK = 'codeMark';

/** A collision costs one wasted re-check. */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function segmentIdOf(sid: string, segmentIndex: number): string {
  return `${sid}:${String(segmentIndex)}`;
}

function maskedBlockText(node: PMNode, projectAtom: (node: PMNode) => string): string {
  const line = lineOf(node);
  if (!line) return '';
  let out = '';
  line.content.forEach((child) => {
    if (child.isText) {
      const text = child.text ?? '';
      out += child.marks.some((mark) => mark.type.name === CODE_MARK) ? ' '.repeat(text.length) : text;
      return;
    }
    out += ' '.repeat(projectAtom(child).length);
  });
  return out;
}

/** Cached by document identity since a ProseMirror document is immutable so the same doc gives the same segments. */
const segmentCache = new WeakMap<PMNode, CheckableSegment[]>();

/**
 * Source and equations are skipped by kind. A segment whose text is not at its own offset in the projection is skipped too.
 */
export function checkableSegments(doc: PMNode, registry: BlockRegistry): CheckableSegment[] {
  const cached = segmentCache.get(doc);
  if (cached) return cached;

  const projection = projectDocument(doc, registry);
  const projectAtom = atomProjector(registry.inlines);
  const blockByPos = new Map(projection.blocks.map((block) => [block.pos, block]));

  const out: CheckableSegment[] = [];
  const masked = new Map<number, string>();
  let currentBlockPos = -1;
  let segmentIndex = -1;

  for (const segment of projection.segments) {
    if (segment.blockPos === currentBlockPos) segmentIndex += 1;
    else {
      currentBlockPos = segment.blockPos;
      segmentIndex = 0;
    }

    if (segment.kind !== 'prose' && segment.kind !== 'imageAlt') continue;
    if (segment.sid.length === 0) continue;
    if (!projection.text.startsWith(segment.text, segment.docOffset)) continue;

    const block = blockByPos.get(segment.blockPos);
    if (!block) continue;

    let blockText = masked.get(segment.blockPos);
    if (blockText === undefined) {
      blockText = maskedBlockText(block.node, projectAtom);
      masked.set(segment.blockPos, blockText);
    }

    const text = blockText.slice(segment.offset, segment.offset + segment.text.length);
    if (text.trim().length === 0) continue;

    const blockPos = block.pos;
    const node = block.node;
    const project = block.module.project;
    const base = segment.offset;

    out.push({
      id: segmentIdOf(segment.sid, segmentIndex),
      sid: segment.sid,
      segmentIndex,
      text,
      hash: hashText(text),
      positionAt: (offset) => blockPos + project.positionOf(node, base + offset),
    });
  }

  segmentCache.set(doc, out);
  return out;
}

/**
 * Returns null when the round trip does not give back text as with an atom whose source is folded into the projection.
 */
export function resolveRange(
  doc: PMNode,
  segment: CheckableSegment,
  start: number,
  end: number,
  text: string,
): { from: number; to: number } | null {
  if (end <= start) return null;
  const from = segment.positionAt(start);
  const to = segment.positionAt(end);
  if (from >= to) return null;
  if (doc.textBetween(from, to) !== text) return null;
  return { from, to };
}
