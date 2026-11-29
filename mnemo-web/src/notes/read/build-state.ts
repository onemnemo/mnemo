// Uses the shared cached schema since ProseMirror compares node types by identity.

import { EditorState } from 'prosemirror-state';
import { editorSchema } from '../editor/schema';
import { createDocumentMapper, type QuarantineReason } from '../editor/mapper/document';
import { numberedListPlugin } from '../editor/pipeline/list-numbers';
import { tableHeaderPlugin } from '../editor/table/header-decorations';
import { codeHighlightPlugin } from '../editor/code/highlight';
import type { BlockRegistry } from '../editor/registry/build';
import type { Block } from '../model/types';

export type NoteReadState =
  | { readonly ok: true; readonly state: EditorState; readonly registry: BlockRegistry }
  | { readonly ok: false; readonly reason: QuarantineReason };

// A quarantine is only for content the schema cannot represent.
export function buildNoteReadState(blocks: readonly Block[]): NoteReadState {
  const { schema, registry } = editorSchema();
  const mapper = createDocumentMapper(schema, registry);
  const result = mapper.toDoc(blocks);
  if (!result.ok) return { ok: false, reason: result.reason };
  // Needed even read-only because list numbers, table headers and syntax colour are computed.
  return {
    ok: true,
    state: EditorState.create({
      schema,
      doc: result.doc,
      plugins: [
        numberedListPlugin(),
        tableHeaderPlugin(),
        codeHighlightPlugin(),
      ],
    }),
    registry,
  };
}
