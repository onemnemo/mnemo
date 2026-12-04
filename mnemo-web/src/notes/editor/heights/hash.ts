import type { Node as PMNode } from 'prosemirror-model';

const FNV_OFFSET = 2166136261;
const FNV_PRIME = 16777619;

const hashes = new WeakMap<PMNode, number>();

function mixString(hash: number, text: string): number {
  let h = hash;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), FNV_PRIME);
  return h;
}

function mixInt(hash: number, value: number): number {
  let h = hash;
  for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((value >>> shift) & 0xff), FNV_PRIME);
  return h;
}

// A node is immutable, so an unchanged block is hashed once per session.
export function blockHash(node: PMNode): number {
  const cached = hashes.get(node);
  if (cached !== undefined) return cached;

  let h = mixString(FNV_OFFSET, node.type.name);
  h = mixString(h, JSON.stringify(node.attrs));
  for (const mark of node.marks) h = mixString(mixString(h, mark.type.name), JSON.stringify(mark.attrs));
  if (node.isText) {
    h = mixString(h, node.text ?? '');
  } else {
    node.forEach((child) => {
      h = mixInt(h, blockHash(child));
    });
  }

  const result = h >>> 0;
  hashes.set(node, result);
  return result;
}
