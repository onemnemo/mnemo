// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { createDocumentMapper } from '../mapper/document';
import { parseBlocks, serializeBlocks } from '../../model/wire';
import { backspaceStructural, convertBlockType, deleteForwardStructural } from './structure';

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

const equation = () => schema.nodes.equationSpan.create({ latex: 'x^2' });
const fraction = () => schema.nodes.fractionSpan.create({ numerator: 1, denominator: 3 });

function para(...content: PMNode[]): PMNode {
  return schema.nodes.paragraph.create(null, schema.nodes.line.create(null, content));
}
function codeBlock(text: string): PMNode {
  return schema.nodes.codeBlock.create(null, schema.nodes.codeLine.create(null, schema.text(text)));
}
function doc(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function lines(document: PMNode): unknown[] {
  const out: unknown[] = [];
  document.descendants((node) => {
    if (node.type.name === 'line' || node.type.name === 'codeLine') out.push(node.toJSON());
  });
  return out;
}

function toCodeBlock(block: PMNode): PMNode {
  const document = doc(block);
  return convertBlockType(
    EditorState.create({ schema, doc: document }).tr,
    0,
    block,
    schema.nodes.codeBlock,
  ).doc;
}

function reopened(document: PMNode): PMNode {
  const wire: unknown = JSON.parse(JSON.stringify(serializeBlocks(mapper.fromDoc(document))));
  const result = mapper.toDoc(parseBlocks(wire));
  if (!result.ok) throw new Error(result.reason.message);
  return result.doc;
}

function run(document: PMNode, command: Command, at: number): PMNode {
  const state = EditorState.create({ schema, doc: document, selection: TextSelection.create(document, at) });
  let next = state;
  command(state, (tr) => {
    next = state.apply(tr);
  });
  return next.doc;
}

describe('atoms that reach a code line', () => {
  it('turns an equation into its source text when a paragraph becomes a code block', () => {
    const converted = toCodeBlock(para(schema.text('RG '), equation(), schema.text(' X')));
    expect(converted.child(0).textContent).toBe('RG x^2 X');
    expect(lines(reopened(converted))).toEqual(lines(converted));
  });

  it('turns a fraction into its source text', () => {
    const converted = toCodeBlock(para(fraction(), schema.text(' left')));
    expect(converted.child(0).textContent).toBe('1/3 left');
    expect(lines(reopened(converted))).toEqual(lines(converted));
  });

  it('flattens an equation when Backspace merges a paragraph into the code block above', () => {
    const document = doc(codeBlock('code'), para(schema.text('a'), equation()));
    const next = run(document, backspaceStructural, document.child(0).nodeSize + 2);
    expect(next.childCount).toBe(1);
    expect(next.child(0).textContent).toBe('codeax^2');
    expect(lines(reopened(next))).toEqual(lines(next));
  });

  it('flattens an equation when Delete pulls the next paragraph into the code block', () => {
    const document = doc(codeBlock('code'), para(equation(), schema.text('b')));
    const next = run(document, deleteForwardStructural, 2 + 'code'.length);
    expect(next.childCount).toBe(1);
    expect(next.child(0).textContent).toBe('codex^2b');
    expect(lines(reopened(next))).toEqual(lines(next));
  });

  it('flattens an equation when Backspace merges a right column paragraph into the code block on the left', () => {
    const cell = (...blocks: PMNode[]) =>
      schema.nodes.columnGroup.create(null, [schema.nodes.line.create(), ...blocks]);
    const columns = schema.nodes.twoColumn.create({ sid: 'tc' }, [
      schema.nodes.line.create(),
      cell(codeBlock('code')),
      cell(para(schema.text('a'), equation()), para(schema.text('keep'))),
    ]);
    const document = doc(columns);
    let at = -1;
    document.descendants((node, pos) => {
      if (at < 0 && node.type.name === 'paragraph') at = pos + 2;
      return at < 0;
    });
    const next = run(document, backspaceStructural, at);
    expect(next.textContent).toContain('codeax^2');
    expect(lines(reopened(next))).toEqual(lines(next));
  });
});
