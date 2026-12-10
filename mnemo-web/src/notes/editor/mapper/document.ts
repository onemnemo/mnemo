import type { Node as PMNode, Schema } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import type { BlockSchema, SerializeContext } from '../registry/types';
import type { Block } from '../../model/types';
import { seedBlock as defaultSeedBlock } from '../../model/factory';
import { normalizeBlocks, type NormalizeIssue } from './normalize';

// A note that cannot be represented is quarantined with its blocks. It is never replaced by an empty note.
export interface QuarantineReason {
  readonly kind: 'invalid-shape' | 'unknown-type' | 'schema-rejected';
  readonly message: string;
  readonly issues: readonly NormalizeIssue[];
}

export type ToDocResult =
  | { readonly ok: true; readonly doc: PMNode }
  | { readonly ok: false; readonly reason: QuarantineReason; readonly blocks: readonly Block[] };

export interface DocumentMapper {
  toDoc(blocks: readonly Block[]): ToDocResult;
  /** The blocks of the top-level nodes from `from` up to `to`, or of the whole document. */
  fromDoc(doc: PMNode, from?: number, to?: number): Block[];
  /** Throws for an unmapped wire type. */
  toNode(block: Block): PMNode;
  fromNode(node: PMNode): Block;
}

export interface MapperDeps {
  /** Injected so tests get fixed output. */
  seedBlock(): Block;
}

export function createDocumentMapper(
  schema: Schema,
  registry: BlockRegistry,
  deps: MapperDeps = { seedBlock: defaultSeedBlock },
): DocumentMapper {
  const blockSchema = schema as unknown as BlockSchema;

  // fromDoc runs on every autosave so unchanged nodes keep identity and reuse cached blocks.
  const fromChildCache = new WeakMap<PMNode, Block>();
  const positionedCache = new WeakMap<PMNode, { index: number; block: Block }>();

  const ctx: SerializeContext = {
    toChild(block) {
      const module = registry.byWireType.get(block.type);
      if (!module) throw new UnknownTypeError(block);
      return module.serialize.toNode(block, blockSchema, ctx);
    },
    fromChild(node) {
      const module = registry.byNodeName.get(node.type.name);
      // Unreachable for any node built from this schema since only a second schema could produce one.
      if (!module) throw new Error(`no block module owns node type "${node.type.name}"`);
      return module.serialize.fromNode(node, ctx);
    },
  };

  return {
    toDoc(blocks) {
      // The schema requires block+ so an empty note is seeded with one block.
      const source = blocks.length > 0 ? blocks : [deps.seedBlock()];
      const { blocks: normalized, issues } = normalizeBlocks(source);
      if (issues.length > 0) {
        return {
          ok: false,
          blocks,
          reason: {
            kind: 'invalid-shape',
            message: issues.map((i) => `${i.blockId}: ${i.detail}`).join('; '),
            issues,
          },
        };
      }

      try {
        const doc = schema.nodes.doc.create(null, normalized.map((block) => ctx.toChild(block)));
        // Content expressions apply only to the whole node so check runs on it.
        doc.check();
        return { ok: true, doc };
      } catch (error) {
        const unknown = error instanceof UnknownTypeError;
        return {
          ok: false,
          blocks,
          reason: {
            kind: unknown ? 'unknown-type' : 'schema-rejected',
            message: error instanceof Error ? error.message : String(error),
            issues: [],
          },
        };
      }
    },

    fromDoc(doc, from = 0, to = doc.childCount) {
      const blocks: Block[] = [];
      for (let index = from; index < to; index++) {
        const child = doc.child(index);
        let block = fromChildCache.get(child);
        if (!block) {
          block = ctx.fromChild(child);
          fromChildCache.set(child, block);
        }
        const positioned = positionedCache.get(child);
        if (positioned && positioned.index === index) {
          blocks.push(positioned.block);
          continue;
        }
        const placed = withDocumentOrder([block], index)[0];
        positionedCache.set(child, { index, block: placed });
        blocks.push(placed);
      }
      return blocks;
    },

    toNode: (block) => ctx.toChild(block),
    fromNode: (node) => ctx.fromChild(node),
  };
}

// Exports and note tools sort by order so writing it keeps them in step.
function withDocumentOrder(blocks: readonly Block[], first = 0): Block[] {
  return blocks.map((block, offset) => {
    const index = first + offset;
    const children = block.children ? withDocumentOrder(block.children) : block.children;
    return block.order === index && children === block.children ? block : { ...block, order: index, children };
  });
}

class UnknownTypeError extends Error {
  constructor(block: Block) {
    super(`no block module owns wire type "${block.type}" (block ${block.id})`);
    this.name = 'UnknownTypeError';
  }
}
