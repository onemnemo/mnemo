// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorState, Selection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import type { Plugin } from 'prosemirror-state';

import { createEditorSchema } from '../editor/schema';
import { blockIdentityPlugin } from '../editor/pipeline/block-identity';
import { blockSelectionKey, blockSelectionPlugin } from '../selection/block-selection-plugin';
import { databaseBlocksPlugin } from '../editor/commands/database-change';
import { clipboardPlugin } from './clipboard-plugin';
import { clearStashedSlice, readStashedSlice } from './internal-buffer';
import { silentPasteProgress, type PasteProgressReporter } from './paste-progress';
import type { PasteAssetSupport } from './stage-assets';
import { MNEMO_CLIPBOARD_MIME, MNEMO_NONCE_ATTR } from './write-clipboard';

const { schema, registry, inline } = createEditorSchema();
const plugin = clipboardPlugin(registry, inline);

const line = (text?: string) => schema.nodes.line.create(null, text ? schema.text(text) : null);
const para = (text: string, sid: string) => schema.nodes.paragraph.create({ sid, id: sid }, line(text));
const docOf = (...blocks: PMNode[]) => schema.nodes.doc.create(null, blocks);

const views: EditorView[] = [];

function mount(doc: PMNode, sids?: readonly string[]): EditorView {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const view = new EditorView(el, {
    state: EditorState.create({ schema, doc, plugins: [blockSelectionPlugin(registry), plugin] }),
  });
  views.push(view);
  if (sids && sids.length > 0) {
    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(sids), anchorSid: sids[0] },
      }),
    );
  }
  return view;
}

function fakeClipboard(): DataTransfer & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    setData: (type: string, data: string) => store.set(type, data),
    getData: (type: string) => store.get(type) ?? '',
  } as unknown as DataTransfer & { store: Map<string, string> };
}

function fire(view: EditorView, kind: 'copy' | 'cut'): { data: DataTransfer & { store: Map<string, string> }; prevented: boolean; handled: boolean } {
  const data = fakeClipboard();
  let prevented = false;
  const event = { clipboardData: data, preventDefault: () => { prevented = true; } } as unknown as ClipboardEvent;
  const handler = plugin.props.handleDOMEvents![kind]!;
  const handled = Boolean((handler as (this: Plugin, v: EditorView, e: ClipboardEvent) => boolean).call(plugin, view, event));
  return { data, prevented, handled };
}

function mountFull(doc: PMNode): EditorView {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const view = new EditorView(el, {
    state: EditorState.create({
      schema,
      doc,
      plugins: [blockIdentityPlugin(registry), blockSelectionPlugin(registry), plugin],
    }),
  });
  views.push(view);
  return view;
}

function firePaste(view: EditorView, data: DataTransfer): boolean {
  const event = { clipboardData: data, preventDefault: () => {} } as unknown as ClipboardEvent;
  const handler = plugin.props.handlePaste!;
  return Boolean((handler as (this: Plugin, v: EditorView, e: ClipboardEvent) => boolean).call(plugin, view, event));
}

function paragraphsReading(view: EditorView, text: string): { sid: string; id: string }[] {
  const out: { sid: string; id: string }[] = [];
  view.state.doc.forEach((node) => {
    if (node.type.name === 'paragraph' && node.textContent === text) {
      out.push({ sid: String(node.attrs.sid), id: String(node.attrs.id) });
    }
  });
  return out;
}

function hrefsIn(view: EditorView): string[] {
  const out: string[] = [];
  view.state.doc.descendants((node) => {
    for (const mark of node.marks) {
      if (mark.type.name === 'link') out.push(String(mark.attrs.href));
    }
    return true;
  });
  return out;
}

const nonceOf = (html: string): string | undefined =>
  new RegExp(`${MNEMO_NONCE_ATTR}="([^"]+)"`).exec(html)?.[1];

describe('clipboardPlugin copy/cut', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  it('writes three fidelity tiers and stashes the exact slice under the nonce', () => {
    const view = mount(docOf(para('one', 's1'), para('two', 's2')), ['s1']);
    const { data, prevented, handled } = fire(view, 'copy');

    expect(handled).toBe(true);
    expect(prevented).toBe(true);
    const html = data.getData('text/html');
    expect(html).toContain(MNEMO_NONCE_ATTR);
    expect(data.getData('text/plain')).toBe('one');
    const nonce = nonceOf(html);
    expect(nonce).toBeTruthy();
    const payload = JSON.parse(data.getData(MNEMO_CLIPBOARD_MIME));
    expect(payload.nonce).toBe(nonce);
    expect(payload.mode).toBe('blocks');
    expect(payload.slice).toBeTruthy();

    const stashed = readStashedSlice(nonce!);
    expect(stashed?.mode).toBe('blocks');
    expect(stashed?.slice.content.child(0).attrs.sid).toBe('s1');
  });

  it('writes an empty paragraph as a blank line in the plain text, and keeps it in the exact slice', () => {
    const view = mount(docOf(para('one', 's1'), para('', 's2'), para('two', 's3')), ['s1', 's2', 's3']);
    const { data } = fire(view, 'copy');

    expect(data.getData('text/plain')).toBe('one\n\n\n\ntwo');
    const nonce = nonceOf(data.getData('text/html'));
    expect(readStashedSlice(nonce!)?.slice.content.childCount).toBe(3);
  });

  it('copies dispatches no document change', () => {
    const view = mount(docOf(para('one', 's1')), ['s1']);
    const before = view.state.doc;
    fire(view, 'copy');
    expect(view.state.doc).toBe(before);
  });

  it('cut writes the payload and then deletes the selected block as one step', () => {
    const view = mount(docOf(para('one', 's1'), para('two', 's2')), ['s1']);
    const { data, handled } = fire(view, 'cut');

    expect(handled).toBe(true);
    expect(data.getData('text/plain')).toBe('one');
    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.child(0).attrs.sid).toBe('s2');
  });

  it('declines when there is nothing to copy', () => {
    const view = mount(docOf(para('', 's1')));
    const { handled, prevented } = fire(view, 'copy');
    expect(handled).toBe(false);
    expect(prevented).toBe(false);
  });
});

describe('clipboardPlugin paste', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  it('pastes a copied block back with a fresh, minted identity', () => {
    const view = mountFull(docOf(para('one', 's1'), para('two', 's2')));

    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(['s1']), anchorSid: 's1' },
      }),
    );
    const { data } = fire(view, 'copy');
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, data)).toBe(true);

    const ones = paragraphsReading(view, 'one');
    expect(ones).toHaveLength(2);
    const original = ones.find((b) => b.sid === 's1');
    const pasted = ones.find((b) => b.sid !== 's1');
    expect(original).toBeTruthy();
    expect(pasted?.sid).toBeTruthy();
    expect(pasted?.sid).not.toBe('s1');
    expect(pasted?.id).toBeTruthy();
    expect(pasted?.id).not.toBe('s1');
  });

  it('replaces an active block selection with the pasted run instead of inserting beside it', () => {
    const view = mountFull(docOf(para('one', 's1'), para('two', 's2'), para('three', 's3')));

    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(['s1']), anchorSid: 's1' },
      }),
    );
    const { data } = fire(view, 'copy');

    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(['s2']), anchorSid: 's2' },
      }),
    );
    expect(firePaste(view, data)).toBe(true);

    const out: string[] = [];
    view.state.doc.forEach((node) => out.push(node.textContent));
    expect(out).toEqual(['one', 'one', 'three']);
  });

  it('rebuilds from our trusted HTML when the session buffer is gone', () => {
    const view = mountFull(docOf(para('one', 's1'), para('two', 's2')));
    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(['s1']), anchorSid: 's1' },
      }),
    );
    const { data } = fire(view, 'copy');
    clearStashedSlice();
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, data)).toBe(true);

    const ones = paragraphsReading(view, 'one');
    expect(ones).toHaveLength(2);
    const pasted = ones.find((b) => b.sid !== 's1');
    expect(pasted?.sid).toBeTruthy();
    expect(pasted?.sid).not.toBe('s1');
  });

  describe('a code block caption', () => {
    const captioned = () =>
      schema.nodes.codeBlock.create(
        { sid: 'c1', id: 'c1', language: 'ts', caption: 'Figure one' },
        schema.nodes.codeLine.create(null, schema.text('let x = 1;')),
      );

    const pastedCaption = (view: EditorView): string => {
      const pasted = view.state.doc.child(view.state.doc.childCount - 1);
      expect(pasted.type.name).toBe('codeBlock');
      return String(pasted.attrs.caption);
    };

    it('survives a copy and paste', () => {
      const view = mountFull(docOf(captioned(), para('two', 's2')));
      view.dispatch(
        view.state.tr.setMeta(blockSelectionKey, {
          type: 'set',
          selection: { selected: new Set(['c1']), anchorSid: 'c1' },
        }),
      );
      const { data } = fire(view, 'copy');
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

      expect(firePaste(view, data)).toBe(true);
      expect(pastedCaption(view)).toBe('Figure one');
    });

    it('survives the paste that has to rebuild from the clipboard HTML', () => {
      const view = mountFull(docOf(captioned(), para('two', 's2')));
      view.dispatch(
        view.state.tr.setMeta(blockSelectionKey, {
          type: 'set',
          selection: { selected: new Set(['c1']), anchorSid: 'c1' },
        }),
      );
      const { data } = fire(view, 'copy');
      clearStashedSlice();
      data.setData(MNEMO_CLIPBOARD_MIME, '');
      view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

      expect(firePaste(view, data)).toBe(true);
      expect(pastedCaption(view)).toBe('Figure one');
    });
  });
});

describe('clipboardPlugin external paste', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  it('sanitises and inserts foreign HTML, dropping script and image', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const foreign = fakeClipboard();
    foreign.setData('text/html', '<p>pasted</p><script>alert(1)</script><img src="http://t/x.png">');
    foreign.setData('text/plain', 'pasted');

    expect(firePaste(view, foreign)).toBe(true);
    const text = view.state.doc.textContent;
    expect(text).toContain('pasted');
    expect(text).not.toContain('alert');
    let images = 0;
    view.state.doc.descendants((node) => {
      if (node.type.name === 'image') images += 1;
      return true;
    });
    expect(images).toBe(0);
  });

  it('claims an over-large HTML paste and degrades to its plain text', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const foreign = fakeClipboard();
    foreign.setData('text/html', `<p>${'a'.repeat(2_100_000)}</p>`);
    foreign.setData('text/plain', 'plain fallback');

    expect(firePaste(view, foreign)).toBe(true);
    expect(view.state.doc.textContent).toContain('plain fallback');
  });

  it('prefers structured markdown on text/plain over an editor\'s trivially wrapped HTML', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', '# Heading\n- one\n- two');
    clip.setData('text/html', '<p># Heading\n- one\n- two</p>');

    expect(firePaste(view, clip)).toBe(true);
    const types: string[] = [];
    view.state.doc.forEach((node) => types.push(node.type.name));
    expect(types).toEqual(['heading', 'bulletItem', 'bulletItem']);
  });

  it('keeps semantic HTML when the plain text carries no markdown structure', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', 'Real Heading');
    clip.setData('text/html', '<h1>Real Heading</h1>');

    expect(firePaste(view, clip)).toBe(true);
    expect(view.state.doc.child(0).type.name).toBe('heading');
    expect(view.state.doc.child(0).textContent).toBe('Real Heading');
  });

  it('keeps rich HTML when a line of its rendered text merely reads like markdown', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', 'Setup\n1. Install the CLI first.');
    clip.setData('text/html', '<h1>Setup</h1><p>1. Install the <a href="https://cli.test">CLI</a> first.</p>');

    expect(firePaste(view, clip)).toBe(true);
    const types: string[] = [];
    view.state.doc.forEach((node) => types.push(node.type.name));
    expect(types).toContain('heading');
    expect(hrefsIn(view)).toEqual(['https://cli.test']);
  });

  it('keeps the links of a list whose plain text carries its own numbering', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', '1. First\n2. Second');
    clip.setData(
      'text/html',
      '<ol><li><a href="https://one.test">First</a></li><li><a href="https://two.test">Second</a></li></ol>',
    );

    expect(firePaste(view, clip)).toBe(true);
    expect(view.state.doc.textContent).toContain('First');
    expect(hrefsIn(view)).toEqual(['https://one.test', 'https://two.test']);
  });

  it('splits a pasted list in after the sentence rather than folding it into the line', () => {
    const view = mountFull(docOf(para('Shopping', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', 'milk\neggs');
    clip.setData('text/html', '<ul><li>milk</li><li>eggs<ul><li>brown</li></ul></li></ul>');

    expect(firePaste(view, clip)).toBe(true);
    const types: string[] = [];
    view.state.doc.forEach((node) => types.push(node.type.name));
    expect(types).toEqual(['paragraph', 'bulletItem', 'bulletItem']);
    expect(view.state.doc.child(0).textContent).toBe('Shopping');
    expect(view.state.doc.child(1).textContent).toBe('milk');
    expect(view.state.doc.child(2).childCount).toBe(2);
    expect(view.state.doc.child(2).child(1).type.name).toBe('bulletItem');
    expect(view.state.doc.child(2).child(1).textContent).toBe('brown');
  });

  it('still folds one plain paragraph of a page into the line at the caret', () => {
    const view = mountFull(docOf(para('Before ', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', 'after');
    clip.setData('text/html', '<p><em>after</em></p>');

    expect(firePaste(view, clip)).toBe(true);
    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.child(0).textContent).toBe('Before after');
  });

  it('drops a control character carried in a rich HTML paste', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData('text/plain', 'onetwo');
    clip.setData('text/html', '<h1>one</h1><p><em>t\u0001wo</em></p>');

    expect(firePaste(view, clip)).toBe(true);
    expect(view.state.doc.textContent).not.toContain('\u0001');
    expect(view.state.doc.child(0).type.name).toBe('heading');
  });
});

describe('clipboardPlugin plain-text markdown paste', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  function plainText(text: string): DataTransfer {
    const data = fakeClipboard();
    data.setData('text/plain', text);
    return data;
  }

  const blockTypes = (view: EditorView): string[] => {
    const out: string[] = [];
    view.state.doc.forEach((node) => out.push(node.type.name));
    return out;
  };

  const markNames = (view: EditorView): string[] => {
    const out: string[] = [];
    view.state.doc.descendants((node) => {
      for (const mark of node.marks) out.push(mark.type.name);
      return true;
    });
    return out;
  };

  it('folds a single plain line into the current line at the caret', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('world'))).toBe(true);
    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.textContent).toBe('startworld');
  });

  it('interprets inline markdown while merging one line', () => {
    const view = mountFull(docOf(para('start ', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('**bold**'))).toBe(true);
    expect(view.state.doc.textContent).toBe('start bold');
    expect(markNames(view)).toContain('strong');
  });

  it('turns a pasted URL into a link', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('https://www.mnemo.one/'))).toBe(true);
    expect(view.state.doc.textContent).toBe('https://www.mnemo.one/');
    expect(hrefsIn(view)).toEqual(['https://www.mnemo.one/']);
  });

  it('turns a pasted markdown link into linked display text', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(
      firePaste(view, plainText('[https://www.mnemo.one/](https://www.mnemo.one/)')),
    ).toBe(true);
    expect(view.state.doc.textContent).toBe('https://www.mnemo.one/');
    expect(hrefsIn(view)).toEqual(['https://www.mnemo.one/']);
  });

  it('uses a pasted URL as the destination of selected text', () => {
    const view = mountFull(docOf(para('Read Mnemo', 's1')));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 7, 12)));

    expect(firePaste(view, plainText('https://www.mnemo.one/'))).toBe(true);
    expect(view.state.doc.textContent).toBe('Read Mnemo');
    expect(hrefsIn(view)).toEqual(['https://www.mnemo.one/']);
  });

  it('turns a multi-block markdown document into real blocks with minted ids', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('# Heading\n- one\n- two'))).toBe(true);
    expect(blockTypes(view)).toEqual(['heading', 'bulletItem', 'bulletItem']);
    view.state.doc.forEach((node) => {
      expect(String(node.attrs.sid)).not.toBe('');
      expect(String(node.attrs.id)).not.toBe('');
    });
  });

  it('reads a fenced code block from pasted text', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('```ts\nconst x = 1;\n```'))).toBe(true);
    expect(blockTypes(view)).toEqual(['codeBlock']);
    const code = view.state.doc.child(0);
    expect(code.attrs.language).toBe('ts');
    expect(code.textContent).toBe('const x = 1;');
  });

  it('keeps a paste inside a code line literal, not re-parsed as markdown', () => {
    const codeBlock = schema.nodes.codeBlock.create(
      { sid: 'c', id: 'c', language: 'js' },
      schema.nodes.codeLine.create(null, schema.text('hi')),
    );
    const view = mountFull(docOf(codeBlock));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('```md'))).toBe(true);
    expect(blockTypes(view)).toEqual(['codeBlock']);
    expect(view.state.doc.child(0).textContent).toContain('```md');
  });

  it('strips an unsafe link but keeps a safe one on the plain-text path', () => {
    const unsafe = mountFull(docOf(para('', 's1')));
    unsafe.dispatch(unsafe.state.tr.setSelection(Selection.atEnd(unsafe.state.doc)));
    expect(firePaste(unsafe, plainText('[click](javascript:alert(1))'))).toBe(true);
    expect(unsafe.state.doc.textContent).toContain('click');
    expect(markNames(unsafe)).not.toContain('link');

    const safe = mountFull(docOf(para('', 's2')));
    safe.dispatch(safe.state.tr.setSelection(Selection.atEnd(safe.state.doc)));
    expect(firePaste(safe, plainText('[ok](https://ok.test)'))).toBe(true);
    const hrefs: string[] = [];
    safe.state.doc.descendants((node) => {
      for (const mark of node.marks) if (mark.type.name === 'link') hrefs.push(String(mark.attrs.href));
      return true;
    });
    expect(hrefs).toEqual(['https://ok.test']);
  });

  it('leaves genuinely empty text to the editor default', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
    expect(firePaste(view, plainText('   '))).toBe(false);
  });

  it('drops a control character from pasted plain text, keeping tab and newline', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('one\u0001\ttwo\nthree'))).toBe(true);
    expect(view.state.doc.textContent).not.toContain('\u0001');
    expect(view.state.doc.textContent).toContain('\t');
    expect(blockTypes(view)).toEqual(['paragraph', 'paragraph']);
  });

  it('reads a bare old-Mac carriage return in pasted text as a line break, not nothing', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('one\rtwo'))).toBe(true);
    expect(blockTypes(view)).toEqual(['paragraph', 'paragraph']);
    expect(view.state.doc.child(0).textContent).toBe('one');
    expect(view.state.doc.child(1).textContent).toBe('two');
  });

  it('reads a Windows line ending in pasted text as a single line break', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('one\r\ntwo'))).toBe(true);
    expect(blockTypes(view)).toEqual(['paragraph', 'paragraph']);
    expect(view.state.doc.child(0).textContent).toBe('one');
    expect(view.state.doc.child(1).textContent).toBe('two');
  });

  it('reads a vertical tab or form feed in pasted text as a line break', () => {
    const view = mountFull(docOf(para('', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('one\u000Btwo\u000Cthree'))).toBe(true);
    expect(blockTypes(view)).toEqual(['paragraph', 'paragraph', 'paragraph']);
    expect(view.state.doc.child(0).textContent).toBe('one');
    expect(view.state.doc.child(1).textContent).toBe('two');
    expect(view.state.doc.child(2).textContent).toBe('three');
  });

  it('drops a control character from a paste landing inside a code line', () => {
    const codeBlock = schema.nodes.codeBlock.create(
      { sid: 'c', id: 'c', language: 'js' },
      schema.nodes.codeLine.create(null, schema.text('hi')),
    );
    const view = mountFull(docOf(codeBlock));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePaste(view, plainText('\u0007bell'))).toBe(true);
    expect(view.state.doc.textContent).toBe('hibell');
  });
});

describe('clipboardPlugin paste hardening', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  function craftedPayload(href: string): string {
    const mark = schema.marks.link.create({ href });
    const block = schema.nodes.paragraph.create(
      { sid: 'a', id: 'a' },
      schema.nodes.line.create(null, schema.text('click me', [mark])),
    );
    const slice = new Slice(Fragment.fromArray([block]), 0, 0);
    return JSON.stringify({ v: 1, nonce: 'attacker', mode: 'blocks', slice: slice.toJSON() });
  }


  it('strips a javascript: link carried in a crafted private-MIME payload', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const hostile = fakeClipboard();
    hostile.setData(MNEMO_CLIPBOARD_MIME, craftedPayload('javascript:alert(document.cookie)'));

    expect(firePaste(view, hostile)).toBe(true);
    expect(view.state.doc.textContent).toContain('click me');
    expect(hrefsIn(view)).toEqual([]);
  });

  it('keeps a safe link from a private-MIME payload', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const clip = fakeClipboard();
    clip.setData(MNEMO_CLIPBOARD_MIME, craftedPayload('https://ok.test'));

    expect(firePaste(view, clip)).toBe(true);
    expect(hrefsIn(view)).toEqual(['https://ok.test']);
  });

  it('does not throw on a malformed private-MIME payload', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const hostile = fakeClipboard();
    hostile.setData(
      MNEMO_CLIPBOARD_MIME,
      JSON.stringify({ v: 1, nonce: 'attacker', mode: 'blocks', slice: { openStart: 0, openEnd: 0, content: [{ type: 'nope' }] } }),
    );
    hostile.setData('text/html', '<p>fallback</p>');

    expect(() => firePaste(view, hostile)).not.toThrow();
    expect(view.state.doc.textContent).toContain('fallback');
  });

  it('rejects an out-of-range open-depth payload without throwing, degrading to HTML', () => {
    const view = mountFull(docOf(para('start', 's1')));
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    const hostile = fakeClipboard();
    hostile.setData(
      MNEMO_CLIPBOARD_MIME,
      JSON.stringify({ v: 1, nonce: 'attacker', mode: 'text', slice: { openStart: 99, openEnd: 99, content: [{ type: 'text', text: 'a' }] } }),
    );
    hostile.setData('text/html', '<p>recovered</p>');

    let handled: boolean | undefined;
    expect(() => { handled = firePaste(view, hostile); }).not.toThrow();
    expect(handled).toBe(true);
    expect(view.state.doc.textContent).toContain('recovered');
  });
});

describe('clipboardPlugin paste image staging', () => {
  beforeEach(() => clearStashedSlice());
  afterEach(() => {
    for (const view of views.splice(0)) view.destroy();
    document.body.innerHTML = '';
  });

  function stagingSupport(overrides: Partial<PasteAssetSupport> = {}): PasteAssetSupport {
    return {
      canStage: (path) => !path.startsWith('http'),
      loadBytes: () => Promise.resolve(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })),
      upload: (file) => Promise.resolve(`staged-${file.name}`),
      ...overrides,
    };
  }

  function mountStaging(
    doc: PMNode,
    support: PasteAssetSupport,
    progress: PasteProgressReporter = silentPasteProgress,
  ): { view: EditorView; plugin: Plugin } {
    const staging = clipboardPlugin(registry, inline, support, progress);
    const el = document.createElement('div');
    document.body.appendChild(el);
    const view = new EditorView(el, {
      state: EditorState.create({
        schema,
        doc,
        plugins: [blockIdentityPlugin(registry), blockSelectionPlugin(registry), staging],
      }),
    });
    views.push(view);
    return { view, plugin: staging };
  }

  function firePasteOn(view: EditorView, staging: Plugin, data: DataTransfer): boolean {
    const event = { clipboardData: data, preventDefault: () => {} } as unknown as ClipboardEvent;
    const handler = staging.props.handlePaste!;
    return Boolean((handler as (this: Plugin, v: EditorView, e: ClipboardEvent) => boolean).call(staging, view, event));
  }

  function markdownImage(text: string): DataTransfer {
    const data = fakeClipboard();
    data.setData('text/plain', text);
    return data;
  }

  const imagePaths = (view: EditorView): string[] => {
    const out: string[] = [];
    view.state.doc.descendants((node) => {
      if (node.type.name === 'image') out.push(String(node.attrs.path));
      return true;
    });
    return out;
  };

  const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  it('restages a pasted markdown image to a fresh id before inserting it', async () => {
    const { view, plugin: staging } = mountStaging(docOf(para('', 's1')), stagingSupport());
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePasteOn(view, staging, markdownImage('![cap](old.png)'))).toBe(true);
    expect(imagePaths(view)).toEqual([]);

    await flush();
    expect(imagePaths(view)).toEqual(['staged-image.png']);
  });

  it('restages the image and copies the database of one paste', async () => {
    const copy = vi.fn(() => Promise.resolve(new Map([['db', 'db-copy']])));
    const staging = clipboardPlugin(registry, inline, stagingSupport(), silentPasteProgress);
    const services = {
      copy,
      shownElsewhere: () => Promise.resolve(new Set(['db'])),
      returned: () => Promise.resolve(),
      confirmDelete: () => Promise.resolve(true),
      moveToTrash: () => Promise.resolve(),
    };
    const view = new EditorView(document.body.appendChild(document.createElement('div')), {
      state: EditorState.create({
        schema,
        doc: docOf(para('', 's1')),
        plugins: [blockIdentityPlugin(registry), blockSelectionPlugin(registry), staging, databaseBlocksPlugin(services)],
      }),
    });
    views.push(view);
    const image = schema.nodes.image.createAndFill({ path: 'old.png' })!;
    const database = schema.nodes.database.create({ databaseId: 'db' }, line());
    const data = fakeClipboard();
    const slice = new Slice(Fragment.fromArray([image, database]), 0, 0).toJSON();
    data.setData(MNEMO_CLIPBOARD_MIME, JSON.stringify({ v: 1, nonce: 'gone', mode: 'blocks', slice }));

    expect(firePasteOn(view, staging, data)).toBe(true);
    await flush();
    await flush();
    const databases: string[] = [];
    view.state.doc.descendants((node) => void (node.type.name === 'database' && databases.push(String(node.attrs.databaseId))));
    expect([imagePaths(view), databases]).toEqual([['staged-image.png'], ['db-copy']]);
    expect(copy).toHaveBeenCalledOnce();
  });

  it('keeps the original reference when the re-upload fails', async () => {
    const support = stagingSupport({ upload: () => Promise.reject(new Error('too large')) });
    const { view, plugin: staging } = mountStaging(docOf(para('', 's1')), support);
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePasteOn(view, staging, markdownImage('![cap](old.png)'))).toBe(true);
    await flush();
    expect(imagePaths(view)).toEqual(['old.png']);
  });

  it('inserts nothing when the paste is cancelled mid-stage', async () => {
    let cancel = () => {};
    const progress: PasteProgressReporter = {
      begin: (_total, onCancel) => {
        cancel = onCancel;
      },
      advance: () => {},
      end: () => {},
    };
    const support = stagingSupport({
      upload: (file) => {
        cancel();
        return Promise.resolve(`staged-${file.name}`);
      },
    });
    const { view, plugin: staging } = mountStaging(docOf(para('', 's1')), support, progress);
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePasteOn(view, staging, markdownImage('![a](one.png)\n![b](two.png)'))).toBe(true);
    await flush();
    expect(imagePaths(view)).toEqual([]);
    expect(view.state.doc.childCount).toBe(1);
  });

  it('leaves a remote image reference unstaged and synchronous', () => {
    const { view, plugin: staging } = mountStaging(docOf(para('', 's1')), stagingSupport());
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePasteOn(view, staging, markdownImage('![cap](http://remote/x.png)'))).toBe(true);
    expect(imagePaths(view)).toEqual(['http://remote/x.png']);
  });

  it('restages an image block copied inside the app, so the copy owns its own asset', async () => {
    const imageBlock = schema.nodes.image.create({ path: 'orig.png', sid: 'i1', id: 'i1' }, line('cap'));
    const { view, plugin: staging } = mountStaging(docOf(imageBlock, para('after', 's2')), stagingSupport());

    view.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(['i1']), anchorSid: 'i1' },
      }),
    );
    const data = fakeClipboard();
    const copyEvent = { clipboardData: data, preventDefault: () => {} } as unknown as ClipboardEvent;
    (staging.props.handleDOMEvents!.copy as (this: Plugin, v: EditorView, e: ClipboardEvent) => boolean).call(
      staging,
      view,
      copyEvent,
    );
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));

    expect(firePasteOn(view, staging, data)).toBe(true);
    await flush();

    const paths = imagePaths(view);
    expect(paths).toContain('orig.png');
    expect(paths).toContain('staged-image.png');
    expect(paths).toHaveLength(2);
  });
});
