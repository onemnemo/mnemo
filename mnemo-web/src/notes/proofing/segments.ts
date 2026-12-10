/**
 * Each segment has its own position function so no answer walks the whole note. Inline code and inline atoms are
 * blanked with spaces so offsets keep their place.
 */

import type { Node as PMNode } from 'prosemirror-model';
import { atomProjector, lineOf } from '../editor/blocks/shared';
import { childrenOf } from '../editor/pipeline/changed-children';
import type { BlockRegistry } from '../editor/registry/build';
import { childStart } from '../editor/view/fragment-index';

export interface CheckableSegment {
  readonly id: string;
  readonly sid: string;
  readonly segmentIndex: number;
  /** Inline code and inline atoms are blanked and the length is kept. */
  readonly text: string;
  readonly hash: string;
  /** The document position of an offset into the text, or -1 when the block is not in the document. */
  positionAt(doc: PMNode, offset: number): number;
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

/**
 * Built once per top-level block. A ProseMirror node is immutable and the same block always gives the same
 * segments.
 */
const blockCache = new WeakMap<PMNode, CheckableSegment[]>();
const segmentCache = new WeakMap<PMNode, CheckableSegment[]>();
const startsCache = new WeakMap<readonly CheckableSegment[], readonly number[]>();

// Where a top-level block starts in a document. Only drawn answers call this and a scan is fast enough.
function startOf(doc: PMNode, top: PMNode): number | null {
  const index = childrenOf(doc).indexOf(top);
  return index < 0 ? null : childStart(doc.content, index);
}

// The segments of one top-level block and the blocks inside it, in the order the document projection lists them.
function segmentsOfTop(top: PMNode, registry: BlockRegistry, projectAtom: (node: PMNode) => string): CheckableSegment[] {
  const cached = blockCache.get(top);
  if (cached) return cached;
  const out: CheckableSegment[] = [];
  const visit = (node: PMNode, rel: number) => {
    const module = registry.byNodeName.get(node.type.name);
    if (!module) return;
    const sid = String(node.attrs.sid ?? '');
    const project = module.project;
    const plain = project.plainText(node);
    let blockText: string | undefined;
    let segmentIndex = -1;
    for (const segment of project.aiSegments(node)) {
      segmentIndex += 1;
      if (segment.kind !== 'prose' && segment.kind !== 'imageAlt') continue;
      if (sid.length === 0) continue;
      if (!plain.startsWith(segment.text, segment.offset)) continue;
      blockText ??= maskedBlockText(node, projectAtom);
      const text = blockText.slice(segment.offset, segment.offset + segment.text.length);
      if (text.trim().length === 0) continue;
      const base = segment.offset;
      out.push({
        id: segmentIdOf(sid, segmentIndex),
        sid,
        segmentIndex,
        text,
        hash: hashText(text),
        positionAt: (doc, offset) => {
          const start = startOf(doc, top);
          return start === null ? -1 : start + rel + project.positionOf(node, base + offset);
        },
      });
    }
    let offset = rel + 1;
    node.forEach((child) => {
      visit(child, offset);
      offset += child.nodeSize;
    });
  };
  visit(top, 0);
  blockCache.set(top, out);
  return out;
}

/**
 * Source and equations are skipped by kind. A segment whose text is not at its own offset in its block's projection is skipped too.
 */
export function checkableSegments(doc: PMNode, registry: BlockRegistry): CheckableSegment[] {
  const cached = segmentCache.get(doc);
  if (cached) return cached;
  const projectAtom = atomProjector(registry.inlines);
  const out: CheckableSegment[] = [];
  const starts: number[] = [];
  doc.forEach((top) => {
    starts.push(out.length);
    for (const segment of segmentsOfTop(top, registry, projectAtom)) out.push(segment);
  });
  segmentCache.set(doc, out);
  startsCache.set(out, starts);
  return out;
}

/** Where the segments of a top-level block start in a list checkableSegments returned. */
export function firstSegmentOf(segments: readonly CheckableSegment[], blockIndex: number): number {
  return startsCache.get(segments)?.[blockIndex] ?? segments.length;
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
  const from = segment.positionAt(doc, start);
  const to = segment.positionAt(doc, end);
  if (from < 0 || from >= to) return null;
  if (doc.textBetween(from, to) !== text) return null;
  return { from, to };
}
