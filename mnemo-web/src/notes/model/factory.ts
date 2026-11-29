import { defaultTextStyle, type Block, type BlockPayload, type BlockType, type InlineSpan } from './types';
import { blockSidLength, mintSid, type RandomSource } from './sid';

export interface NewBlockOptions {
  readonly type?: BlockType;
  readonly spans?: readonly InlineSpan[];
  readonly payload?: BlockPayload;
  readonly children?: readonly Block[] | null;
  readonly meta?: Record<string, unknown>;
  readonly order?: number;
  readonly random?: RandomSource;
}

// Callers must add each new sid to taken when minting a batch.
export function createBlock(taken: ReadonlySet<string>, options: NewBlockOptions = {}): Block {
  return {
    id: crypto.randomUUID(),
    sid: mintSid(taken, blockSidLength, options.random),
    type: options.type ?? 'Text',
    // Every block keeps at least one span as the C# reader requires.
    spans: options.spans ? [...options.spans] : [{ kind: 'text', text: '', style: { ...defaultTextStyle } }],
    payload: options.payload ?? { kind: 'empty' },
    meta: options.meta ?? {},
    // Placeholder only since the writer reindexes blocks by position on save.
    order: options.order ?? 0,
    children: options.children ? [...options.children] : null,
  };
}

// The schema requires block+ so an empty document cannot be represented.
export function seedBlock(random?: RandomSource): Block {
  return createBlock(new Set(), { random });
}
