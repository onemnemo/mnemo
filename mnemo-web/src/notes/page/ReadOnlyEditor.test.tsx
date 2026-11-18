// @vitest-environment jsdom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore } from '@/settings/store';

import { ReadOnlyEditor } from './ReadOnlyEditor';

vi.mock('../editor/view/useEditorView', () => ({ useEditorView: () => ({ ref: { current: null } }) }));
vi.mock('../editor/view/NodeViewPortal', () => ({ NodeViewPortals: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const props = { noteId: 'n', state: {} as never, registry: {} as never };

function mount(): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(<ReadOnlyEditor {...props} />));
  return host;
}

afterEach(() => {
  document.body.replaceChildren();
  useSettingsStore.setState({ values: {}, loaded: true });
});

describe('the read-only note', () => {
  it('centres block equations by default', () => {
    expect(mount().querySelector('.notes-doc')?.getAttribute('data-equation-align')).toBe('centre');
  });

  it('follows the left choice', () => {
    useSettingsStore.setState({ values: { 'Editor.EquationAlign': 'left' }, loaded: true });
    expect(mount().querySelector('.notes-doc')?.getAttribute('data-equation-align')).toBe('left');
  });
});
