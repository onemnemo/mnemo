import type { AttributeSpec, Node as PMNode, NodeSpec, NodeType, Schema } from 'prosemirror-model';
import type {
  AiSegment,
  AnyBlockModule,
  BlockProjection,
  BlockSchema,
  EstimateContext,
  MdContext,
  SerializeContext,
  SlashContribution,
  CommandContribution,
  InputTriggerContribution,
  InvariantContribution,
  RealizedBlockViewFactory,
} from '../registry/types';
import type { Block, BlockPayload, BlockType, InlineSpan } from '../../model/types';
import type { InlineMapper } from '../mapper/inline';

/** Measuring here would force layout at startup. */
export const metrics = {
  bodyLineHeight: 26,
  bodyCharWidth: 8.2,
  blockPaddingY: 8,
  headingLineHeight: [0, 44, 36, 30, 27] as const,
  headingCharWidth: [0, 17, 14, 11.5, 10] as const,
} as const;

export function wrappedHeight(
  text: string,
  width: number,
  lineHeight: number,
  charWidth: number,
): number {
  const perLine = Math.max(1, Math.floor(width / charWidth));
  const hardLines = text.split('\n');
  let lines = 0;
  for (const line of hardLines) lines += Math.max(1, Math.ceil(line.length / perLine));
  return lines * lineHeight + metrics.blockPaddingY;
}

export interface BlockDefinition<TAttrs extends Record<string, unknown>> {
  readonly nodeName: string;
  readonly wireTypes: readonly BlockType[];

  readonly lineKind?: 'line' | 'codeLine';
  /** Must still start with a line. */
  readonly content?: string;
  readonly attrs?: Record<string, AttributeSpec>;
  /** Pick rather than Omit since Omit would widen the any index signature and lose parameter types. */
  readonly nodeOptions?: Pick<
    NodeSpec,
    'parseDOM' | 'toDOM' | 'defining' | 'isolating' | 'atom' | 'selectable' | 'draggable'
  >;
  /** Toggle commands read this since the invariant would undo a toggle. */
  readonly forcedMarks?: readonly string[];
  readonly holdsCaret?: boolean;
  readonly softWrapEnter?: boolean;

  attrsFrom(block: Block): TAttrs;
  wireFrom(node: PMNode): { type: BlockType; payload: BlockPayload };
  /** Only heading needs this since it maps four wire types onto one node. */
  wireTypeFrom?(node: PMNode): BlockType;
  /** The payload is read as authoritative since Code and Image store one string in both spans and payload. */
  spansFor?(block: Block): readonly InlineSpan[];

  toMarkdown(node: PMNode, ctx: MdContext, inline: string): string;
  segmentsFor?(node: PMNode, text: string): readonly AiSegment[];
  estimate?(node: PMNode, ctx: EstimateContext, text: string): number;

  /** A list since heading is one node behind four wire types. */
  readonly slash?: readonly SlashContribution[];
  readonly commands?: readonly CommandContribution[];
  readonly inputTriggers?: readonly InputTriggerContribution[];
  readonly invariants?: readonly InvariantContribution[];
  readonly realizedView?: RealizedBlockViewFactory<TAttrs>;
}

export const containerBlockNames: ReadonlySet<string> = new Set([
  'twoColumn',
  'columnGroup',
  // A cell is not scenery because its line holds the caret and the text.
  'table',
  'tableRow',
]);

export function createTwoColumn(
  schema: Schema,
  lanes: { left?: PMNode; right?: PMNode },
  identity: Record<string, unknown> = {},
  meta: Record<string, unknown> = {},
): PMNode {
  const { twoColumn, columnGroup, paragraph, line } = schema.nodes;
  const lane = (block?: PMNode) =>
    columnGroup.create(null, [line.create(), block ?? paragraph.create(null, line.create())]);
  return twoColumn.create({ ...identity, meta }, [
    line.create(),
    lane(lanes.left),
    lane(lanes.right),
  ]);
}

/** Crossing one on the way down ends the walk. */
export const opaqueBlockNames: ReadonlySet<string> = new Set(['table']);

/** A split keeps the same type. */
export const listItemBlockNames: ReadonlySet<string> = new Set([
  'bulletItem',
  'numberedItem',
  'checklistItem',
]);

export function isListItem(node: PMNode): boolean {
  return listItemBlockNames.has(node.type.name);
}

export function lineIsCaretTarget(type: NodeType): boolean {
  return !containerBlockNames.has(type.name) && type.spec.holdsCaret !== false;
}

export function lineOf(node: PMNode): PMNode | null {
  const first = node.firstChild;
  if (!first) return null;
  return first.type.name === 'line' || first.type.name === 'codeLine' ? first : null;
}

export function lineText(node: PMNode): string {
  const line = lineOf(node);
  return line ? line.textContent : '';
}

export function blockChildrenOf(node: PMNode): PMNode[] {
  const out: PMNode[] = [];
  node.forEach((child, _offset, index) => {
    if (index === 0 && (child.type.name === 'line' || child.type.name === 'codeLine')) return;
    out.push(child);
  });
  return out;
}

/** A module-level registry would rule out two schemas in one process. */
export interface BlockDeps {
  readonly inline: InlineMapper;
  projectAtom(node: PMNode): string;
}

export function defineBlock<TAttrs extends Record<string, unknown>>(
  def: BlockDefinition<TAttrs>,
  deps: BlockDeps,
): AnyBlockModule {
  const inline = deps.inline;
  const lineKind = def.lineKind ?? 'line';
  const content = def.content ?? `${lineKind} block*`;

  function projectPlainText(node: PMNode): string {
    const line = lineOf(node);
    if (!line) return '';
    let text = '';
    line.content.forEach((child) => {
      if (child.isText) {
        text += child.text ?? '';
        return;
      }
      // An atom projects its source text but takes one PM position.
      text += deps.projectAtom(child);
    });
    return text;
  }

  const project: BlockProjection = {
    plainText: projectPlainText,
    aiSegments(node) {
      const text = projectPlainText(node);
      if (def.segmentsFor) return def.segmentsFor(node, text);
      return text.length > 0 ? [{ kind: 'prose', text, offset: 0 }] : [];
    },
    /** A caller adds getPos() since the line content begins at 2. */
    positionOf(node, offset) {
      const line = lineOf(node);
      if (!line) return 1;
      let textSeen = 0;
      let pos = 2;
      let result: number | null = null;
      line.content.forEach((child) => {
        if (result !== null) return;
        if (child.isText) {
          const length = (child.text ?? '').length;
          if (offset <= textSeen + length) {
            result = pos + (offset - textSeen);
            return;
          }
          textSeen += length;
          pos += length;
          return;
        }
        const length = deps.projectAtom(child).length;
        // An offset inside an atom has no finer position than the atom itself.
        if (offset < textSeen + length) {
          result = pos;
          return;
        }
        textSeen += length;
        pos += 1;
      });
      return result ?? pos;
    },
  };

  const node: NodeSpec = {
    ...def.nodeOptions,
    content,
    group: 'block',
    attrs: def.attrs,
    // Omitted rather than undefined since spec.forcedMarks is read by presence.
    ...(def.forcedMarks ? { forcedMarks: def.forcedMarks } : {}),
    ...(def.holdsCaret === false ? { holdsCaret: false } : {}),
    ...(def.softWrapEnter === true ? { softWrapEnter: true } : {}),
  };

  return {
    nodeName: def.nodeName,
    wireTypes: def.wireTypes,
    node,

    wireTypeOf: def.wireTypeFrom ?? (() => def.wireTypes[0]),

    serialize: {
      toNode(block: Block, schema: BlockSchema, ctx: SerializeContext): PMNode {
        const spans = def.spansFor ? def.spansFor(block) : block.spans;
        const lineNode = schema.nodes[lineKind].create(
          null,
          // A code line forbids marks so spans arrive unstyled.
          inline.toInline(spans, schema, { withMarks: lineKind !== 'codeLine' }),
        );
        const children = (block.children ?? []).map((child) => ctx.toChild(child));
        return schema.nodes[def.nodeName].create(
          {
            id: block.id,
            sid: block.sid,
            order: block.order,
            meta: block.meta,
            ...def.attrsFrom(block),
          },
          [lineNode, ...children],
        );
      },

      fromNode(node: PMNode, ctx: SerializeContext): Block {
        const line = lineOf(node);
        const { type, payload } = def.wireFrom(node);
        const children = blockChildrenOf(node).map((child) => ctx.fromChild(child));
        return {
          id: String(node.attrs.id ?? ''),
          sid: String(node.attrs.sid ?? ''),
          type,
          spans: line ? inline.fromInline(line) : [],
          payload,
          // Copied so a consumer cannot mutate the document through the returned block.
          meta: { ...((node.attrs.meta ?? {}) as Record<string, unknown>) },
          order: Number(node.attrs.order) || 0,
          // An empty array is a shape the C# writer never emits.
          children: children.length > 0 ? children : null,
        };
      },

      toMarkdown(node: PMNode, ctx: MdContext): string {
        const line = lineOf(node);
        return def.toMarkdown(node, ctx, line ? ctx.serializeInline(line) : '');
      },
    },

    project,

    estimateHeight(node: PMNode, ctx: EstimateContext): number {
      const text = projectPlainText(node);
      if (def.estimate) return def.estimate(node, ctx, text);
      let height = wrappedHeight(
        text,
        ctx.availableWidth,
        metrics.bodyLineHeight,
        metrics.bodyCharWidth,
      );
      for (const child of blockChildrenOf(node)) height += ctx.estimateChild(child);
      return height;
    },

    slash: def.slash,
    commands: def.commands,
    inputTriggers: def.inputTriggers,
    invariants: def.invariants,
    // The registry hands every view the same args shape so the attrs are cast here.
    realizedView: def.realizedView as RealizedBlockViewFactory<Record<string, unknown>> | undefined,
  };
}

export function atomProjector(
  inlineModules: readonly { nodeName: string; projectText(node: PMNode): string }[],
): (node: PMNode) => string {
  const byName = new Map(inlineModules.map((m) => [m.nodeName, m]));
  return (node) => byName.get(node.type.name)?.projectText(node) ?? '';
}
