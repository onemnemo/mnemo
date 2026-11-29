// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DOMParser as PMDOMParser } from 'prosemirror-model';

import { createEditorSchema } from './index';

const { schema } = createEditorSchema();
const parser = PMDOMParser.fromSchema(schema);

function parseHtml(html: string) {
  const el = document.createElement('div');
  el.innerHTML = html;
  return parser.parse(el);
}

describe('line whitespace on DOM read-back', () => {
  it('preserves a newline inside our own line element', () => {
    const doc = parseHtml('<blockquote><div data-line="">one\ntwo</div></blockquote>');
    expect(doc.firstChild!.type.name).toBe('quote');
    expect(doc.firstChild!.textContent).toBe('one\ntwo');
  });

  it('preserves a newline while typing', () => {
    const doc = parseHtml('<blockquote><div data-line="">A quoted line\nx</div></blockquote>');
    expect(doc.firstChild!.textContent).toBe('A quoted line\nx');
  });

  it('still collapses whitespace in external HTML', () => {
    const doc = parseHtml('<p>one\ntwo</p>');
    expect(doc.firstChild!.textContent).toBe('one two');
  });
});
