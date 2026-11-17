// @vitest-environment jsdom

import { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';
import { afterEach, describe, expect, it } from 'vitest';

import { buildNoteEditState } from '../edit/build-edit-state';
import { blockOf, liveSegmentIds, locatedIssueFor, text } from './fixtures';
import { installMenuTrigger } from './menu-trigger';
import { proofingKey } from './proofing-plugin';

afterEach(() => {
  document.body.replaceChildren();
});

function harness(value: string, word: string) {
  const built = buildNoteEditState([blockOf({ sid: 'a', spans: [text(value)] })]);
  if (!built.ok) throw new Error('quarantined');
  const wrapper = document.createElement('div');
  document.body.appendChild(wrapper);
  const mount = document.createElement('div');
  wrapper.appendChild(mount);
  const view = new EditorView(mount, { state: built.state });
  const located = locatedIssueFor(view.state.doc, 'a', word);
  view.dispatch(
    view.state.tr.setMeta(proofingKey, {
      type: 'answers',
      liveSegmentIds: liveSegmentIds(view.state.doc),
      segmentIds: [located.issue.segmentId],
      issues: [located],
    }),
  );
  const menus: MouseEvent[] = [];
  wrapper.addEventListener('contextmenu', (event) => menus.push(event));
  const uninstall = installMenuTrigger(view);
  const select = (from: number, to = from) =>
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
  const press = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true, ...init });
    view.dom.dispatchEvent(event);
    return event;
  };
  return { view, located, menus, select, press, uninstall };
}

describe('installMenuTrigger', () => {
  it('raises the context menu event for a caret inside a mark', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.located.from + 2);
    const event = h.press();
    expect(h.menus).toHaveLength(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('answers at both edges of a mark', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.located.to);
    h.press();
    h.select(h.located.from);
    h.press();
    expect(h.menus).toHaveLength(2);
  });

  it('does nothing with the caret outside a mark', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.view.state.doc.content.size - 2);
    const event = h.press();
    expect(h.menus).toHaveLength(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it('does nothing with a range selected', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.located.from, h.located.to);
    const event = h.press();
    expect(h.menus).toHaveLength(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves the chord alone during composition', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.located.from + 2);
    const event = h.press({ isComposing: true });
    expect(h.menus).toHaveLength(0);
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores other chords and stops after uninstall', () => {
    const h = harness('a wrongg word', 'wrongg');
    h.select(h.located.from + 2);
    h.press({ shiftKey: true });
    h.press({ altKey: false });
    h.uninstall();
    h.press();
    expect(h.menus).toHaveLength(0);
  });
});
