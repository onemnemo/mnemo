import type { Node as PMNode } from 'prosemirror-model';

// Finds a top-level block by sid. The hint is where it was last seen. The common case then reads one child.
export function indexOfSid(doc: PMNode, sid: string, hint: number): number {
  const count = doc.childCount;
  if (hint >= 0 && hint < count && doc.child(hint).attrs.sid === sid) return hint;
  for (let distance = 1; distance < count; distance += 1) {
    const before = hint - distance;
    const after = hint + distance;
    if (before >= 0 && before < count && doc.child(before).attrs.sid === sid) return before;
    if (after >= 0 && after < count && doc.child(after).attrs.sid === sid) return after;
    if (before < 0 && after >= count) break;
  }
  return -1;
}
