import type { Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import { projectDocument } from './document';

// Runs rather than a split so repeated whitespace never adds an empty word.
export function countWords(text: string): number {
  const runs = text.match(/\S+/g);
  return runs ? runs.length : 0;
}

export function documentWordCount(doc: PMNode, registry: BlockRegistry): number {
  return countWords(projectDocument(doc, registry).text);
}
