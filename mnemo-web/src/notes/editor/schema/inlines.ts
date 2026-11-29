import type { Node as PMNode } from 'prosemirror-model';
import type { BlockSchema, InlineModule } from '../registry/types';
import { defaultTextStyle, type EquationSpan, type FractionSpan } from '../../model/types';

const atomBase = {
  inline: true,
  atom: true,
  group: 'inline',
  marks: '_',
} as const;

export const equationInline: InlineModule = {
  nodeName: 'equationSpan',
  spanKind: 'equation',
  node: {
    ...atomBase,
    attrs: { latex: { default: '' } },
    parseDOM: [
      {
        tag: 'span[data-equation]',
        getAttrs: (n) => ({ latex: (n as HTMLElement).getAttribute('data-equation') ?? '' }),
      },
    ],
    toDOM: (node) => ['span', { 'data-equation': String(node.attrs.latex) }],
  },
  serialize: {
    toNode: (span, schema) =>
      schema.nodes.equationSpan.create({ latex: (span as EquationSpan).latex }),
    fromNode: (node): EquationSpan => ({
      kind: 'equation',
      latex: String(node.attrs.latex ?? ''),
      style: { ...defaultTextStyle },
    }),
  },
  projectText: (node: PMNode) => String(node.attrs.latex ?? ''),
};

export const fractionInline: InlineModule = {
  nodeName: 'fractionSpan',
  spanKind: 'fraction',
  node: {
    ...atomBase,
    attrs: { numerator: { default: 0 }, denominator: { default: 1 } },
    parseDOM: [
      {
        tag: 'span[data-fraction]',
        getAttrs: (n) => {
          const raw = (n as HTMLElement).getAttribute('data-fraction') ?? '';
          const [num, den] = raw.split('/');
          return { numerator: Number(num) || 0, denominator: Number(den) || 1 };
        },
      },
    ],
    toDOM: (node) => [
      'span',
      { 'data-fraction': `${String(node.attrs.numerator)}/${String(node.attrs.denominator)}` },
    ],
  },
  serialize: {
    toNode: (span, schema: BlockSchema) => {
      const fraction = span as FractionSpan;
      return schema.nodes.fractionSpan.create({
        numerator: fraction.numerator,
        // A zero or negative denominator cannot render so it is clamped here too.
        denominator: fraction.denominator > 0 ? fraction.denominator : 1,
      });
    },
    fromNode: (node): FractionSpan => ({
      kind: 'fraction',
      numerator: Number(node.attrs.numerator) || 0,
      denominator: Number(node.attrs.denominator) || 1,
      style: { ...defaultTextStyle },
    }),
  },
  projectText: (node: PMNode) =>
    `${String(node.attrs.numerator)}/${String(node.attrs.denominator)}`,
};

export const inlineModules: readonly InlineModule[] = [equationInline, fractionInline];
