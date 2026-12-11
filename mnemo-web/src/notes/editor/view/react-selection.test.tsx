// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, onTestFinished } from 'vitest';

import { hideFromReactSelection } from './react-selection';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no contentEditable property, so the browser's is stood in for.
it('keeps React from walking the editor on every commit', () => {
  Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('contenteditable') ?? 'inherit';
    },
    set(this: HTMLElement, value: string) {
      this.setAttribute('contenteditable', value);
    },
  });
  const editor = document.createElement('div');
  const host = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.tabIndex = 0;
  const text = document.createTextNode('hello');
  editor.append(text);
  document.body.append(editor, host);
  const root = createRoot(host);
  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    delete (HTMLElement.prototype as { contentEditable?: string }).contentEditable;
  });

  let visits = 0;
  Object.defineProperty(text, 'nodeType', { get: () => ((visits += 1), 3) });
  editor.focus();
  getSelection()?.collapse(text, 2);

  visits = 0;
  act(() => root.render('one'));
  expect(visits).toBeGreaterThan(0);

  hideFromReactSelection(editor);
  visits = 0;
  act(() => root.render('two'));
  expect(visits).toBe(0);

  editor.contentEditable = 'false';
  expect(editor.getAttribute('contenteditable')).toBe('false');
});
