import { Fragment, type Node as PMNode, type Schema } from 'prosemirror-model';
import type { InvariantContribution } from '../registry/types';
import { blockChildrenOf, lineOf } from './shared';

const structuralParents: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ['columnGroup', new Set(['twoColumn'])],
  ['tableRow', new Set(['table'])],
  ['tableCell', new Set(['tableRow'])],
]);

function strandedIn(typeName: string, parentName: string): boolean {
  const allowed = structuralParents.get(typeName);
  return allowed !== undefined && !allowed.has(parentName);
}

function unstranded(
  parentName: string,
  children: readonly PMNode[],
  schema: Schema,
): PMNode[] | null {
  let changed = false;
  const out: PMNode[] = [];
  for (const child of children) {
    if (strandedIn(child.type.name, parentName)) {
      changed = true;
      const line = lineOf(child);
      if (line && line.content.size > 0) out.push(schema.nodes.paragraph.create(null, line));
      // Kept blocks move into parentName so a row lifted from a heading leaves its cells there.
      const kept = blockChildrenOf(child);
      out.push(...(unstranded(parentName, kept, schema) ?? kept));
      continue;
    }
    const inner = unstranded(child.type.name, blockChildrenOf(child), schema);
    if (!inner) {
      out.push(child);
      continue;
    }
    changed = true;
    const line = lineOf(child);
    out.push(child.copy(Fragment.fromArray(line ? [line, ...inner] : inner)));
  }
  return changed ? out : null;
}

// The whole parent is rewritten because a dissolved container leaves siblings behind.
export function containmentInvariant(nodeName: string): InvariantContribution {
  return {
    id: `containment.${nodeName}`,
    order: 8,
    apply(ctx) {
      const { tr } = ctx;
      const schema = ctx.state.schema;
      const { paragraph, line } = schema.nodes;
      if (!paragraph || !line) return null;

      let touched = false;
      for (const range of ctx.changedRanges) {
        const from = Math.max(0, range.from);
        const to = Math.min(ctx.state.doc.content.size, range.to);
        if (from > to) continue;
        ctx.state.doc.nodesBetween(from, to, (node, pos, parent) => {
          if (node.type.name !== nodeName) return true;
          if (!parent || !strandedIn(nodeName, parent.type.name)) return true;

          // Read from the live doc because an earlier rewrite in this pass may have moved the parent.
          const $node = ctx.state.doc.resolve(pos);
          const atDoc = $node.depth === 0;
          const at = atDoc ? 0 : tr.mapping.map($node.before($node.depth));
          const live = atDoc ? tr.doc : tr.doc.nodeAt(at);
          if (!live || live.type.name !== parent.type.name) return false;

          const kept = unstranded(live.type.name, blockChildrenOf(live), schema);
          if (!kept) return false;
          const ownLine = lineOf(live);
          const content = ownLine ? [ownLine, ...kept] : kept;
          if (!live.type.validContent(Fragment.fromArray(content))) {
            // A parent left empty is not valid so a placeholder line is seeded.
            content.push(paragraph.create(null, line.create()));
            if (!live.type.validContent(Fragment.fromArray(content))) return false;
          }
          tr.replaceWith(
            atDoc ? 0 : at + 1,
            atDoc ? tr.doc.content.size : at + live.nodeSize - 1,
            content,
          );
          touched = true;
          return false;
        });
      }
      return touched ? tr : null;
    },
  };
}
