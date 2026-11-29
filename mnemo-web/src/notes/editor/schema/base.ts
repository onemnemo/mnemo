import type { NodeSpec } from 'prosemirror-model';

export const docSpec: NodeSpec = {
  content: 'block+',
};

// Whitespace pre must sit on the node because the DOM re-parse reads only the node type.
export const lineSpec: NodeSpec = {
  content: 'inline*',
  marks: '_',
  whitespace: 'pre',
  parseDOM: [{ tag: 'div[data-line]' }],
  toDOM: () => ['div', { 'data-line': '' }, 0],
};

export const codeLineSpec: NodeSpec = {
  // Atoms are allowed because text would drop an equation span in a code block.
  content: '(text | equationSpan | fractionSpan)*',
  marks: '',
  code: true,
  parseDOM: [{ tag: 'div[data-code-line]', preserveWhitespace: 'full' }],
  toDOM: () => ['div', { 'data-code-line': '' }, 0],
};

export const textSpec: NodeSpec = {
  group: 'inline',
};

// Declared before every module node since ProseMirror fills a content expression with the first matching type.
export const baseNodes: Readonly<Record<string, NodeSpec>> = Object.freeze({
  doc: docSpec,
  line: lineSpec,
  codeLine: codeLineSpec,
  text: textSpec,
});

export const baseNodeNames: readonly string[] = Object.keys(baseNodes);
