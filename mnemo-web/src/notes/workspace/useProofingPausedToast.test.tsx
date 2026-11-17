// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { useToastStore } from '@/stores/toast';
import { resetProofingPausedToasts, useProofingPausedToast } from './useProofingPausedToast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({ noteId, paused }: { noteId: string; paused: boolean }) {
  useProofingPausedToast(noteId, paused);
  return <div data-testid="title-area" />;
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  useToastStore.setState({ toasts: [] });
  resetProofingPausedToasts();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (noteId: string, paused: boolean) => act(() => root.render(<Probe noteId={noteId} paused={paused} />));
const count = () => useToastStore.getState().toasts.length;

describe('useProofingPausedToast', () => {
  it('puts nothing in the page and raises no toast while not paused', () => {
    render('a', false);
    expect(count()).toBe(0);
    expect(container.textContent).toBe('');
  });

  it('raises one info toast when spelling pauses and leaves the page text alone', () => {
    render('a', false);
    render('a', true);
    expect(count()).toBe(1);
    expect(useToastStore.getState().toasts[0]?.type).toBe('info');
    expect(container.textContent).toBe('');
  });

  it('does not repeat on re-render, resume, or switching back to the same note', () => {
    render('a', true);
    render('a', true);
    render('a', false);
    render('a', true);
    render('b', false);
    render('a', true);
    expect(count()).toBe(1);
  });

  it('tells again for a different note', () => {
    render('a', true);
    render('b', true);
    expect(count()).toBe(2);
  });
});
