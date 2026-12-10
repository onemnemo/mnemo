import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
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

// Only top-level headings are listed, so the walk stays at the top level, and a heading's text is
// kept per node since the outline is read again after every edit.
const headingOf = new WeakMap<PMNode, { level: HeadingLevel; text: string } | null>();

export function documentHeadings(doc: PMNode, registry: BlockRegistry): HeadingEntry[] {
  const out: HeadingEntry[] = [];
  doc.forEach((child, pos) => {
    let heading = headingOf.get(child);
    if (heading === undefined) {
      heading = null;
      const module = registry.byNodeName.get(child.type.name);
      const level = module ? headingLevels[module.wireTypeOf(child)] : undefined;
      if (module && level !== undefined) {
        const text = module.project.plainText(child).replace(/\s+/g, ' ').trim();
        if (text.length > 0) heading = { level, text };
      }
      headingOf.set(child, heading);
    }
    if (heading) out.push({ sid: String(child.attrs.sid ?? ''), pos, level: heading.level, text: heading.text });
  });
  return out;
}
