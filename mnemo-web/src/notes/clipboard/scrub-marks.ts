// A pasted slice skips the HTML parser's href check so an unsafe href is removed before it is stored.

import { Fragment, type Mark, type Node as PMNode, Slice } from 'prosemirror-model';

import { isSafeUrl } from '../editor/schema/safe-url';

export function dropUnsafeLinks(slice: Slice): Slice {
  const content = scrubFragment(slice.content);
  return content === slice.content ? slice : new Slice(content, slice.openStart, slice.openEnd);
}

function scrubFragment(fragment: Fragment): Fragment {
  const out: PMNode[] = [];
  let changed = false;
  fragment.forEach((child) => {
    const scrubbed = scrubNode(child);
    if (scrubbed !== child) changed = true;
    out.push(scrubbed);
  });
  return changed ? Fragment.fromArray(out) : fragment;
}

function scrubNode(node: PMNode): PMNode {
  const marks = safeMarks(node.marks);
  if (node.isText) return marks === node.marks ? node : node.mark(marks);

  const content = scrubFragment(node.content);
  if (content === node.content && marks === node.marks) return node;
  return node.type.create(node.attrs, content, marks);
}

function safeMarks(marks: readonly Mark[]): readonly Mark[] {
  if (!marks.some(isUnsafeLink)) return marks;
  return marks.filter((mark) => !isUnsafeLink(mark));
}

function isUnsafeLink(mark: Mark): boolean {
  return mark.type.name === 'link' && !isSafeUrl(String(mark.attrs.href));
}
