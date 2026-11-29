import type { MarkSpec, Node as PMNode, NodeSpec } from 'prosemirror-model';
import { buildBlockRegistry } from './build';
import { RegistryValidationError } from './validate';
import type { RegistryInput, RegistryIssue, ValidateOptions } from './validate';
import type {
  AiSegment,
  AnyBlockModule,
  AnyMarkModule,
  EstimateContext,
  InlineModule,
  SerializeContext,
} from './types';
import type { Block, BlockType } from '../../model/types';

export const baseNodes: Readonly<Record<string, NodeSpec>> = Object.freeze({
  doc: { content: 'block+' },
  text: { group: 'inline' },
  line: { content: 'inline*' },
});

export function testEstimateContext(overrides: Partial<EstimateContext> = {}): EstimateContext {
  return {
    availableWidth: 720,
    estimateChild() {
      throw new Error('estimateChild is not implemented in this fixture context');
    },
    ...overrides,
  };
}

export function testSerializeContext(overrides: Partial<SerializeContext> = {}): SerializeContext {
  return {
    toChild() {
      throw new Error('toChild is not implemented in this fixture context');
    },
    fromChild() {
      throw new Error('fromChild is not implemented in this fixture context');
    },
    ...overrides,
  };
}

// Leave out sid because buildBlockRegistry merges it and a redeclaration fails validation.

const headingLevelByWireType: Readonly<Record<string, number>> = Object.freeze({
  Heading1: 1,
  Heading2: 2,
  Heading3: 3,
  Heading4: 4,
});

const headingWireTypeByLevel: Readonly<Record<number, BlockType>> = Object.freeze({
  1: 'Heading1',
  2: 'Heading2',
  3: 'Heading3',
  4: 'Heading4',
});

function headingPlainText(node: PMNode): string {
  return node.firstChild ? node.firstChild.textContent : '';
}

function headingAiSegments(node: PMNode): readonly AiSegment[] {
  const text = headingPlainText(node);
  return text.length === 0 ? [] : [{ kind: 'prose', text, offset: 0 }];
}

function headingPositionOf(_node: PMNode, offset: number): number {
  return offset + 1;
}

export const headingModule: AnyBlockModule = {
  nodeName: 'heading',
  wireTypes: ['Heading1', 'Heading2', 'Heading3', 'Heading4'],
  wireTypeOf: (node) =>
    (['Heading1', 'Heading2', 'Heading3', 'Heading4'] as const)[Number(node.attrs.level) - 1] ??
    'Heading1',
  node: {
    content: 'line block*',
    group: 'block',
    attrs: { level: { default: 1 } },
  },
  serialize: {
    toNode(block, schema) {
      const level = headingLevelByWireType[block.type] ?? 1;
      const line = schema.nodes.line.create();
      return schema.nodes.heading.create({ level, sid: block.sid }, line);
    },
    fromNode(node) {
      const level = node.attrs.level as number;
      return {
        id: '',
        sid: (node.attrs.sid as string) ?? '',
        type: headingWireTypeByLevel[level] ?? 'Heading1',
        spans: [],
        payload: { kind: 'empty' },
        meta: {},
        order: 0,
        children: null,
      };
    },
    toMarkdown(node) {
      const level = node.attrs.level as number;
      return `${'#'.repeat(level)} ${headingPlainText(node)}`;
    },
  },
  project: {
    plainText: headingPlainText,
    aiSegments: headingAiSegments,
    positionOf: headingPositionOf,
  },
  estimateHeight(node) {
    return this.nodeName.length + headingPlainText(node).length;
  },
};

function paragraphPlainText(node: PMNode): string {
  return node.firstChild ? node.firstChild.textContent : '';
}

function paragraphAiSegments(node: PMNode): readonly AiSegment[] {
  const text = paragraphPlainText(node);
  return text.length === 0 ? [] : [{ kind: 'prose', text, offset: 0 }];
}

function paragraphPositionOf(_node: PMNode, offset: number): number {
  return offset + 1;
}

export const paragraphModule: AnyBlockModule = {
  nodeName: 'paragraph',
  wireTypes: ['Text'],
  wireTypeOf: () => 'Text',
  node: {
    content: 'line block*',
    group: 'block',
  },
  realizedView() {
    return { dom: {} as unknown as HTMLElement };
  },
  serialize: {
    toNode(block, schema) {
      const line = schema.nodes.line.create();
      return schema.nodes.paragraph.create({ sid: block.sid }, line);
    },
    fromNode(node) {
      return {
        id: '',
        sid: (node.attrs.sid as string) ?? '',
        type: 'Text',
        spans: [],
        payload: { kind: 'empty' },
        meta: {},
        order: 0,
        children: null,
      };
    },
    toMarkdown(node) {
      return paragraphPlainText(node);
    },
  },
  project: {
    plainText: paragraphPlainText,
    aiSegments: paragraphAiSegments,
    positionOf: paragraphPositionOf,
  },
  estimateHeight(node) {
    return 20 + paragraphPlainText(node).length;
  },
};

export const strongMark: AnyMarkModule = {
  markName: 'strong',
  mark: {
    parseDOM: [{ tag: 'strong' }],
    toDOM() {
      return ['strong', 0];
    },
  },
  styleKey: 'bold',
  markdown: { open: '**', close: '**' },
};

export const linkMark: AnyMarkModule = {
  markName: 'link',
  mark: {
    attrs: { href: { default: null } },
    toDOM(mark) {
      return ['a', { href: mark.attrs.href as string }, 0];
    },
  },
  styleKey: 'linkUrl',
  toAttrs(value) {
    return value === null ? null : { href: value as string };
  },
  fromAttrs(attrs) {
    return (attrs.href as string | null) ?? null;
  },
};

export function testMarkSpec(): MarkSpec {
  return {};
}

export const equationInlineModule: InlineModule = {
  nodeName: 'equationSpan',
  spanKind: 'equation',
  node: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { latex: { default: '' } },
  },
  serialize: {
    toNode(span, schema) {
      const latex = typeof span === 'object' && span !== null ? (span as { latex?: string }).latex ?? '' : '';
      return schema.nodes.equationSpan.create({ latex });
    },
    fromNode(node) {
      return { kind: 'equation', latex: (node.attrs.latex as string) ?? '' };
    },
  },
  projectText(node) {
    return (node.attrs.latex as string) ?? '';
  },
};

export function makeBlock(type: BlockType, sid: string, overrides: Partial<Block> = {}): Block {
  return {
    id: 'test-block',
    sid,
    type,
    spans: [],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
    ...overrides,
  };
}

type BlockModuleFixture = Partial<AnyBlockModule> & Pick<AnyBlockModule, 'nodeName' | 'wireTypes'>;

export function makeTestBlockModule(overrides: BlockModuleFixture): AnyBlockModule {
  const nodeName = overrides.nodeName;
  const base: AnyBlockModule = {
    nodeName,
    wireTypes: overrides.wireTypes,
    wireTypeOf: () => overrides.wireTypes[0],
    node: { group: 'block' },
    serialize: {
      toNode() {
        throw new Error(`${nodeName} fixture: toNode is not implemented`);
      },
      fromNode() {
        throw new Error(`${nodeName} fixture: fromNode is not implemented`);
      },
      toMarkdown() {
        return '';
      },
    },
    project: {
      plainText() {
        return '';
      },
      aiSegments() {
        return [];
      },
      positionOf() {
        return 0;
      },
    },
    estimateHeight() {
      return 1;
    },
  };
  return { ...base, ...overrides };
}

type InlineModuleFixture = Partial<InlineModule> & Pick<InlineModule, 'nodeName' | 'spanKind'>;

export function makeTestInlineModule(overrides: InlineModuleFixture): InlineModule {
  const nodeName = overrides.nodeName;
  const base: InlineModule = {
    nodeName,
    spanKind: overrides.spanKind,
    node: { group: 'inline', inline: true, atom: true },
    serialize: {
      toNode() {
        throw new Error(`${nodeName} fixture: toNode is not implemented`);
      },
      fromNode() {
        throw new Error(`${nodeName} fixture: fromNode is not implemented`);
      },
    },
    projectText() {
      return '';
    },
  };
  return { ...base, ...overrides };
}

export function buildOrThrowIssues(
  input: RegistryInput,
  options: ValidateOptions = {},
): readonly RegistryIssue[] {
  try {
    buildBlockRegistry(input, options);
  } catch (error) {
    if (error instanceof RegistryValidationError) return error.issues;
    throw error;
  }
  throw new Error('expected buildBlockRegistry to throw RegistryValidationError');
}
