import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import type { AiSegment, AnyBlockModule } from '../registry/types';
import type { BlockType } from '../../model/types';

export interface BlockEntry {
  readonly node: PMNode;
  readonly pos: number;
  readonly sid: string;
  readonly id: string;
  readonly type: BlockType;
  readonly depth: number;
  readonly index: number;
  readonly parentSid: string | null;
  readonly module: AnyBlockModule;
  readonly childCount: number;
}

const blockWalkCache = new WeakMap<PMNode, BlockEntry[]>();

export function walkBlocks(doc: PMNode, registry: BlockRegistry): BlockEntry[] {
  const cached = blockWalkCache.get(doc);
  if (cached) return cached;

  const out: BlockEntry[] = [];

  const visit = (parent: PMNode, parentPos: number, parentSid: string | null, depth: number) => {
    // A node's content begins one position after the node itself so the document uses -1.
    let offset = parentPos + 1;
    let index = 0;

    parent.forEach((child) => {
      const pos = offset;
      offset += child.nodeSize;

      const module = registry.byNodeName.get(child.type.name);
      if (!module) return;

      const sid = String(child.attrs.sid ?? '');
      out.push({
        node: child,
        pos,
        sid,
        id: String(child.attrs.id ?? ''),
        type: module.wireTypeOf(child),
        depth,
        index,
        parentSid,
        module,
        childCount: countBlockChildren(child, registry),
      });
      index += 1;

      visit(child, pos, sid, depth + 1);
    });
  };

  visit(doc, -1, null, 0);
  blockWalkCache.set(doc, out);
  return out;
}

function countBlockChildren(node: PMNode, registry: BlockRegistry): number {
  let n = 0;
  node.forEach((child) => {
    if (registry.byNodeName.has(child.type.name)) n += 1;
  });
  return n;
}

export interface DocumentSegment extends AiSegment {
  readonly sid: string;
  readonly blockPos: number;
  readonly docOffset: number;
}

export interface DocumentProjection {
  readonly text: string;
  readonly segments: readonly DocumentSegment[];
  readonly blocks: readonly BlockEntry[];
  // Where each block's text ends, before its newline, so the next block starts one past it.
  readonly blockEnds: readonly number[];
}

const documentProjectionCache = new WeakMap<PMNode, DocumentProjection>();

export function projectDocument(doc: PMNode, registry: BlockRegistry): DocumentProjection {
  const cached = documentProjectionCache.get(doc);
  if (cached) return cached;

  const blocks = walkBlocks(doc, registry);
  const segments: DocumentSegment[] = [];
  const parts: string[] = [];
  const blockEnds: number[] = [];
  let docOffset = 0;

  for (const block of blocks) {
    const text = block.module.project.plainText(block.node);
    for (const segment of block.module.project.aiSegments(block.node)) {
      segments.push({
        ...segment,
        sid: block.sid,
        blockPos: block.pos,
        docOffset: docOffset + segment.offset,
      });
    }
    parts.push(text);
    blockEnds.push(docOffset + text.length);
    // Every block adds a separator even the last so offsets never depend on later blocks.
    docOffset += text.length + 1;
  }

  const projection: DocumentProjection = {
    text: parts.length > 0 ? `${parts.join('\n')}\n` : '',
    segments,
    blocks,
    blockEnds,
  };
  documentProjectionCache.set(doc, projection);
  return projection;
}

// An inline atom projects its LaTeX source yet occupies one position so offsets do not map by addition.
export function documentPositionOf(projection: DocumentProjection, offset: number): number | null {
  const { blocks, blockEnds } = projection;
  // The first block whose end is at or past the offset, so an offset at a block end resolves to that block.
  let lo = 0;
  let hi = blockEnds.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (blockEnds[mid] < offset) lo = mid + 1;
    else hi = mid;
  }
  if (lo === blocks.length) return null;
  const block = blocks[lo];
  const start = lo === 0 ? 0 : blockEnds[lo - 1] + 1;
  return block.pos + block.module.project.positionOf(block.node, offset - start);
}
