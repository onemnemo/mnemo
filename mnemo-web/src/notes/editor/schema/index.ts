// Built once and shared since PM compares node types by identity so a second schema breaks documents.
import { Schema } from 'prosemirror-model';
import '../speedups';
import { buildBlockRegistry, type BlockRegistry } from '../registry/build';
import type { BlockSchema } from '../registry/types';
import { createInlineMapper, type InlineMapper } from '../mapper/inline';
import { createBlockModules } from '../blocks';
import { atomProjector } from '../blocks/shared';
import { withAtomViews } from '../atoms';
import { baseNodes } from './base';
import { markModules } from './marks';
import { inlineModules } from './inlines';

export interface EditorSchema {
  readonly schema: Schema;
  readonly registry: BlockRegistry;
  readonly inline: InlineMapper;
}

let cached: EditorSchema | null = null;

export function editorSchema(): EditorSchema {
  cached ??= createEditorSchema();
  return cached;
}

export function createEditorSchema(): EditorSchema {
  const inlines = withAtomViews(inlineModules);
  const inline = createInlineMapper(markModules, inlines);
  const deps = { inline, projectAtom: atomProjector(inlines) };
  const blocks = createBlockModules(deps);

  const registry = buildBlockRegistry(
    { blocks, marks: markModules, inlines },
    { baseNodes },
  );

  const schema = new Schema({
    nodes: registry.nodeSpecs,
    marks: registry.markSpecs,
  });

  return { schema, registry, inline };
}

export function asBlockSchema(schema: Schema): BlockSchema {
  return schema as unknown as BlockSchema;
}

export { baseNodes, baseNodeNames } from './base';
export { markModules } from './marks';
export { inlineModules } from './inlines';
