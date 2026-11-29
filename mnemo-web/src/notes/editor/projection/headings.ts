import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import { walkBlocks } from './document';
import type { BlockType } from '../../model/types';

export type HeadingLevel = 1 | 2 | 3 | 4;

export interface HeadingEntry {
  readonly sid: string;
  readonly pos: number;
  readonly level: HeadingLevel;
  readonly text: string;
}

const headingLevels: Partial<Record<BlockType, HeadingLevel>> = {
  Heading1: 1,
  Heading2: 2,
  Heading3: 3,
  Heading4: 4,
};

export function documentHeadings(doc: PMNode, registry: BlockRegistry): HeadingEntry[] {
  const out: HeadingEntry[] = [];
  for (const entry of walkBlocks(doc, registry)) {
    if (entry.depth !== 0) continue;
    const level = headingLevels[entry.type];
    if (level === undefined) continue;

    const text = entry.module.project.plainText(entry.node).replace(/\s+/g, ' ').trim();
    if (text.length === 0) continue;

    out.push({ sid: entry.sid, pos: entry.pos, level, text });
  }
  return out;
}
