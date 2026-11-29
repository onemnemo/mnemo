import type { Node as PMNode } from 'prosemirror-model';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { renderMath } from './katex';

interface FractionParts {
  readonly numerator: number;
  readonly denominator: number;
}

function partsOf(node: PMNode): FractionParts {
  return {
    numerator: Number(node.attrs.numerator) || 0,
    // The serializer clamps on the way in. Clamping again here covers other paths.
    denominator: Number(node.attrs.denominator) > 0 ? Number(node.attrs.denominator) : 1,
  };
}

function labelOf(parts: FractionParts): string {
  return `${String(parts.numerator)}/${String(parts.denominator)}`;
}

function sourceOf(parts: FractionParts): string {
  return `\\frac{${String(parts.numerator)}}{${String(parts.denominator)}}`;
}

export function fractionView(args: RealizedBlockViewArgs<Record<string, unknown>>): RealizedBlockView {
  const dom = document.createElement('span');
  dom.className = 'notes-atom notes-fraction';
  dom.setAttribute('contenteditable', 'false');

  let current = partsOf(args.node);
  renderMath(dom, sourceOf(current), labelOf(current));

  return {
    dom,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      const next = partsOf(node);
      if (next.numerator !== current.numerator || next.denominator !== current.denominator) {
        current = next;
        renderMath(dom, sourceOf(next), labelOf(next));
      }
      return true;
    },
  };
}
