// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { invariantPipeline } from '../pipeline/invariants';
import { backspaceStructural, splitBlock } from '../commands/structure';
import { inputTriggerPlugin } from './input-triggers';

const { schema, registry } = createEditorSchema();

const NBSP = String.fromCharCode(0x00a0);


function line(...content: PMNode[]): PMNode {
  return schema.nodes.line.create(null, content.length > 0 ? content : null);
}
function para(...content: PMNode[]): PMNode {
  return schema.nodes.paragraph.create(null, line(...content));
}
function text(value: string): PMNode {
  return schema.text(value);
}
function equation(latex: string): PMNode {
  return schema.nodes.equationSpan.create({ latex });
}
function doc(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

function caretAt(offset: number): number {
  return 2 + offset;
}

interface TypeOptions {
  readonly composing?: boolean;
}

function type(
  document: PMNode,
  caret: number,
  char: string,
  options: TypeOptions = {},
): { state: EditorState; handled: boolean } {
  const plugin = inputTriggerPlugin(registry);
  const initial = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, caret),
    plugins: [invariantPipeline(registry)],
  });
  const view = {
    state: initial,
    composing: options.composing ?? false,
    dispatch(tr: import('prosemirror-state').Transaction) {
      view.state = view.state.apply(tr);
    },
  };
  const handled = plugin.props.handleTextInput!.call(
    plugin,
    view as unknown as EditorView,
    caret,
    caret,
    char,
    () => view.state.tr,
  );
  return { state: view.state, handled: Boolean(handled) };
}

function equations(document: PMNode): string[] {
  const found: string[] = [];
  document.descendants((node) => {
    if (node.type.name === 'equationSpan') found.push(String(node.attrs.latex));
  });
  return found;
}

function firstBlock(document: PMNode): PMNode {
  return document.firstChild!;
}

function press(
  document: PMNode,
  caret: number,
  command: typeof splitBlock,
): { doc: PMNode; handled: boolean } {
  let state = EditorState.create({
    schema,
    doc: document,
    selection: TextSelection.create(document, caret),
    plugins: [invariantPipeline(registry)],
  });
  const handled = command(state, (tr) => {
    state = state.apply(tr);
  });
  return { doc: state.doc, handled };
}


describe('composition', () => {
  it('does not fire a shortcut while an IME composition is active', () => {
    const d = doc(para(text('-')));
    const { state, handled } = type(d, caretAt(1), ' ', { composing: true });

    expect(handled).toBe(false);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
    expect(firstBlock(state.doc).textContent).toBe('-');
  });

  it('still fires the same shortcut once composition has ended', () => {
    const d = doc(para(text('-')));
    const { state, handled } = type(d, caretAt(1), ' ', { composing: false });

    expect(handled).toBe(true);
    expect(firstBlock(state.doc).type.name).toBe('bulletItem');
  });

  it('does not convert a composed heading marker mid-composition', () => {
    const d = doc(para(text('#')));
    const { state, handled } = type(d, caretAt(1), ' ', { composing: true });

    expect(handled).toBe(false);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
  });
});


describe('inline atoms in the line', () => {
  it('does not fire a leading marker when an atom precedes it, and keeps the atom', () => {
    const d = doc(para(equation('E = mc^2'), text('-')));
    const { state, handled } = type(d, caretAt(2), ' ');

    expect(handled).toBe(false);
    expect(equations(state.doc)).toEqual(['E = mc^2']);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
  });

  it('does not clear a whole line whose only remaining content is an atom', () => {
    const d = doc(para(text('#'), equation('\\pi r^2')));
    const { state } = type(d, caretAt(1), ' ');

    expect(equations(state.doc)).toEqual(['\\pi r^2']);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
    expect(firstBlock(state.doc).textContent).toBe('# ');
  });

  it('still fires normally when the atom sits in a different block', () => {
    const d = doc(para(equation('x^2')), para(text('-')));
    const caret = 2 + para(equation('x^2')).nodeSize + 1;
    const { state, handled } = type(d, caret, ' ');

    expect(handled).toBe(true);
    expect(equations(state.doc)).toEqual(['x^2']);
    expect(state.doc.child(1).type.name).toBe('bulletItem');
  });
});


describe('structural commands over inline atoms', () => {
  function bullet(...content: PMNode[]): PMNode {
    return schema.nodes.bulletItem.create(null, line(...content));
  }

  it('does not treat a bullet holding only an equation as an empty item', () => {
    const d = doc(bullet(equation('a^2 + b^2')));
    const { doc: after, handled } = press(d, caretAt(1), splitBlock);

    expect(handled).toBe(true);
    expect(equations(after)).toEqual(['a^2 + b^2']);
    expect(after.firstChild!.type.name).toBe('bulletItem');
  });

  it('does not delete a paragraph whose only content is an equation on Backspace', () => {
    const d = doc(para(text('keep me')), para(equation('\\int_0^1 x')));
    const caret = 2 + para(text('keep me')).nodeSize;
    const { doc: after, handled } = press(d, caret, backspaceStructural);

    expect(handled).toBe(true);
    expect(equations(after)).toEqual(['\\int_0^1 x']);
  });

  it('still treats a genuinely empty item as empty', () => {
    const d = doc(bullet());
    const { doc: after } = press(d, caretAt(0), splitBlock);

    expect(after.firstChild!.type.name).toBe('paragraph');
  });
});


describe('astral, combining and bidirectional text', () => {
  it('keeps an emoji remainder intact when a leading marker converts', () => {
    const d = doc(para(text('-👩‍👩‍👧‍👦 family')));
    const { state, handled } = type(d, caretAt(1), ' ');

    expect(handled).toBe(true);
    expect(firstBlock(state.doc).type.name).toBe('bulletItem');
    expect(firstBlock(state.doc).textContent).toBe('👩‍👩‍👧‍👦 family');
  });

  it('keeps a combining mark attached to its base character', () => {
    const combining = 'é';
    const d = doc(para(text(`-${combining}tude`)));
    const { state, handled } = type(d, caretAt(1), ' ');

    expect(handled).toBe(true);
    expect(firstBlock(state.doc).textContent).toBe(`${combining}tude`);
  });

  it('keeps RTL text intact, and does not treat its logical order as visual', () => {
    const d = doc(para(text('-مرحبا بالعالم')));
    const { state, handled } = type(d, caretAt(1), ' ');

    expect(handled).toBe(true);
    expect(firstBlock(state.doc).type.name).toBe('bulletItem');
    expect(firstBlock(state.doc).textContent).toBe('مرحبا بالعالم');
  });

  it('does not fire when an astral character precedes the marker', () => {
    const d = doc(para(text('𝔘-')));
    const { state, handled } = type(d, caretAt(3), ' ');

    expect(handled).toBe(false);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
  });

  it('does not treat a non-breaking space as the trigger character', () => {
    const d = doc(para(text('-')));
    const { state, handled } = type(d, caretAt(1), NBSP);

    expect(handled).toBe(false);
    expect(firstBlock(state.doc).type.name).toBe('paragraph');
  });
});
