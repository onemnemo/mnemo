import type { MarkSpec, Node as PMNode, NodeSpec } from 'prosemirror-model';
import {
  RegistryValidationError,
  validateRegistry,
  type RegistryInput,
  type ValidateOptions,
} from './validate';
import { commonBlockAttrs } from './types';
import type {
  AnyBlockModule,
  AnyMarkModule,
  BlockModule,
  CommandContribution,
  EstimateContext,
  InlineModule,
  InputTriggerContribution,
  InvariantContribution,
  RealizedBlockView,
  RealizedBlockViewArgs,
  SlashContribution,
} from './types';
import type { BlockType, TextStyle } from '../../model/types';

export interface SlashEntry extends SlashContribution {
  readonly nodeName: string;
}

export interface CommandEntry extends CommandContribution {
  readonly nodeName: string;
}

export interface InputTriggerEntry extends InputTriggerContribution {
  readonly nodeName: string;
}

export interface InvariantEntry extends InvariantContribution {
  readonly nodeName: string;
}

export type HeightEstimator = (node: PMNode, ctx: EstimateContext) => number;
export type RealizedViewFactory = (
  args: RealizedBlockViewArgs<Record<string, unknown>>,
) => RealizedBlockView;

export interface BlockRegistry {
  readonly modules: readonly AnyBlockModule[];
  readonly marks: readonly AnyMarkModule[];
  readonly inlines: readonly InlineModule[];

  readonly byNodeName: ReadonlyMap<string, AnyBlockModule>;
  readonly byWireType: ReadonlyMap<BlockType, AnyBlockModule>;
  readonly markByStyleKey: ReadonlyMap<keyof TextStyle, AnyMarkModule>;
  readonly inlineBySpanKind: ReadonlyMap<string, InlineModule>;

  // Base nodes come first since ProseMirror picks the first match.
  readonly nodeSpecs: Readonly<Record<string, NodeSpec>>;
  readonly markSpecs: Readonly<Record<string, MarkSpec>>;

  readonly estimators: ReadonlyMap<string, HeightEstimator>;
  readonly realizedViews: ReadonlyMap<string, RealizedViewFactory>;

  readonly slash: readonly SlashEntry[];
  readonly commands: ReadonlyMap<string, CommandEntry>;
  readonly inputTriggers: readonly InputTriggerEntry[];
  readonly invariants: readonly InvariantEntry[];
}

export type BuildOptions = ValidateOptions;

export function buildBlockRegistry(
  input: RegistryInput,
  options: BuildOptions = {},
): BlockRegistry {
  const issues = validateRegistry(input, options);
  if (issues.length > 0) throw new RegistryValidationError(issues);

  const modules = input.blocks;
  const marks = input.marks ?? [];
  const inlines = input.inlines ?? [];

  const byNodeName = new Map<string, AnyBlockModule>();
  const byWireType = new Map<BlockType, AnyBlockModule>();
  const estimators = new Map<string, HeightEstimator>();
  const realizedViews = new Map<string, RealizedViewFactory>();
  const nodeSpecs: Record<string, NodeSpec> = { ...(options.baseNodes ?? {}) };
  const slash: SlashEntry[] = [];
  const commands = new Map<string, CommandEntry>();
  const inputTriggers: InputTriggerEntry[] = [];
  const invariants: InvariantEntry[] = [];

  for (const module of modules) {
    byNodeName.set(module.nodeName, module);
    for (const wire of module.wireTypes) byWireType.set(wire, module);

    // Merged here since a dropped sid or meta declaration breaks the round trip.
    nodeSpecs[module.nodeName] = {
      ...module.node,
      attrs: { ...commonBlockAttrs, ...(module.node.attrs ?? {}) },
    };

    // Methods are bound here because a spread copy would rebind this.
    estimators.set(module.nodeName, module.estimateHeight.bind(module));
    if (module.realizedView) {
      realizedViews.set(module.nodeName, module.realizedView.bind(module) as RealizedViewFactory);
    }

    for (const entry of module.slash ?? []) {
      slash.push({
        ...entry,
        nodeName: module.nodeName,
        insert: entry.insert.bind(entry),
        available: entry.available?.bind(entry),
      });
    }
    for (const command of module.commands ?? []) {
      commands.set(command.id, {
        ...command,
        nodeName: module.nodeName,
        isAvailable: command.isAvailable?.bind(command),
      });
    }
    for (const trigger of module.inputTriggers ?? []) {
      inputTriggers.push({
        ...trigger,
        nodeName: module.nodeName,
        handler: trigger.handler.bind(trigger),
      });
    }
    for (const invariant of module.invariants ?? []) {
      invariants.push({
        ...invariant,
        nodeName: module.nodeName,
        apply: invariant.apply.bind(invariant),
      });
    }
  }

  const inlineBySpanKind = new Map<string, InlineModule>();
  for (const inline of inlines) {
    nodeSpecs[inline.nodeName] = inline.node;
    inlineBySpanKind.set(inline.spanKind, inline);
    if (inline.realizedView) {
      realizedViews.set(inline.nodeName, inline.realizedView.bind(inline) as RealizedViewFactory);
    }
  }

  const markSpecs: Record<string, MarkSpec> = {};
  const markByStyleKey = new Map<keyof TextStyle, AnyMarkModule>();
  for (const mark of marks) {
    markSpecs[mark.markName] = mark.mark;
    markByStyleKey.set(mark.styleKey, mark);
  }

  // Array sort is stable so ties keep registration order.
  invariants.sort((a, b) => a.order - b.order);

  return Object.freeze({
    modules: Object.freeze([...modules]),
    marks: Object.freeze([...marks]),
    inlines: Object.freeze([...inlines]),
    byNodeName,
    byWireType,
    markByStyleKey,
    inlineBySpanKind,
    nodeSpecs: Object.freeze(nodeSpecs),
    markSpecs: Object.freeze(markSpecs),
    estimators,
    realizedViews,
    slash: Object.freeze(slash),
    commands,
    inputTriggers: Object.freeze(inputTriggers),
    invariants: Object.freeze(invariants),
  });
}

export function defineBlockModule<TAttrs extends Record<string, unknown>>(
  module: BlockModule<TAttrs>,
): AnyBlockModule {
  return module as AnyBlockModule;
}
