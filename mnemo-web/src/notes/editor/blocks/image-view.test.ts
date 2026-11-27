// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EditorState, type Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import { createEditorSchema } from '../schema';
import { takeImagePress } from '../chrome/image-press';
import { createPortalRegistry, type PortalRegistry } from '../view/portal-registry';
import { captionRevealFor } from './image-caption-reveal';
import { imageView } from './image-view';
import { useI18nStore } from '../../../i18n/store';
import type { BlockShellHost, EditorServices, RealizedBlockViewArgs } from '../registry/types';

const { schema, registry } = createEditorSchema();

function line(text?: string): PMNode {
  return schema.nodes.line.create(null, text ? schema.text(text) : null);
}
function image(attrs: Record<string, unknown>, caption?: string): PMNode {
  return schema.nodes.image.create(attrs, line(caption));
}

const host: BlockShellHost = { mode: 'realized', requestMode() {}, destroy() {} };

function mountImage(
  attrs: Record<string, unknown>,
  options: {
    editable?: boolean;
    url?: EditorServices['assetUrl'];
    fault?: EditorServices['assetFault'];
    /** Present in the app, absent in a harness with no React tree to portal into. */
    portals?: PortalRegistry;
    caption?: string;
    upload?: EditorServices['uploadAsset'];
  } = {},
) {
  const doc = schema.nodes.doc.create(null, [image(attrs, options.caption)]);
  let state = EditorState.create({ schema, doc });
  const dispatched: Transaction[] = [];
  let focused = 0;
  const view = {
    get state() {
      return state;
    },
    editable: options.editable ?? true,
    dispatch(tr: Transaction) {
      dispatched.push(tr);
      state = state.apply(tr);
    },
    focus() {
      focused += 1;
    },
  } as unknown as EditorView;

  const url = options.url ?? ((path: string) => `/api/notes/assets/${path}`);
  const loadCalls: string[] = [];
  const services: EditorServices = {
    resolveNoteTitle: () => undefined,
    assetUrl: (path) => {
      loadCalls.push(path);
      return url(path);
    },
    assetFault: options.fault ?? (() => Promise.resolve('missing')),
    uploadAsset: options.upload ?? (() => Promise.reject(new Error('unused'))),
    registry,
    portals: options.portals,
  };

  const args: RealizedBlockViewArgs<Record<string, unknown>> = {
    node: doc.firstChild!,
    view,
    getPos: () => 0,
    attrs: doc.firstChild!.attrs,
    host,
    services,
  };
  const realized = imageView(args);
  return { realized, view, dispatched, loadCalls, currentState: () => state, focusCount: () => focused };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

/** A macrotask later, for the paths that chain more than two promises before they dispatch. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const png = (name: string): File => new File([new Uint8Array([1])], name, { type: 'image/png' });

/**
 * A drag event carrying `files`. jsdom has no DragEvent or DataTransfer, and a real transfer
 * cannot be given files outside a live drag, so only what the handlers read is faked: the
 * `types` a dragover can see and the `files` a drop can.
 */
function dragEvent(type: string, files: readonly File[] | null): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', {
    value: files === null ? null : { files, types: ['Files'], dropEffect: 'none' },
  });
  return event;
}

/** Uploads that answer in order, each with its own asset id, and remember what they were given. */
function recordingUploads(): { upload: EditorServices['uploadAsset']; given: File[] } {
  const given: File[] = [];
  return {
    given,
    upload: (file) => {
      given.push(file);
      return Promise.resolve(`asset-${String(given.length)}`);
    },
  };
}

describe('image NodeView', () => {
  it('renders an empty block as a placeholder card with the caption as content', () => {
    const { realized, loadCalls } = mountImage({ path: '' });
    expect(realized.dom.tagName).toBe('FIGURE');
    expect(realized.dom.getAttribute('data-image')).toBe('');
    expect(realized.dom.querySelector('.notes-image-card-placeholder')).not.toBeNull();
    expect(realized.contentDOM).toBe(realized.dom.querySelector('.notes-image-caption'));
    expect(realized.dom.querySelector('.notes-image-media')!.getAttribute('contenteditable')).toBe('false');
    // Nothing to fetch for an empty reference.
    expect(loadCalls).toHaveLength(0);
  });

  it('holds the media and the caption directly, with the caption still the content', () => {
    const { realized } = mountImage({ path: '' });
    const media = realized.dom.querySelector('.notes-image-media')!;
    const caption = realized.dom.querySelector('.notes-image-caption')!;
    // Both children of the figure, the caption second: the figure is the box that hugs the
    // picture, so the caption is at the picture's width and moves with it. No box between.
    expect(Array.from(realized.dom.children)).toEqual([media, caption]);
    expect(realized.contentDOM).toBe(caption);
    // Only the row is taken away from the editor; a figure marked uneditable takes the caption
    // with it and the caret has nowhere to land.
    expect(realized.dom.getAttribute('contenteditable')).toBeNull();
    expect(media.getAttribute('contenteditable')).toBe('false');
  });

  it('takes the column while there is nothing to hug, and hugs the picture once there is', async () => {
    const { realized } = mountImage({ path: 'aaaa.png' });
    // Bytes in flight: the skeleton is a fraction of the row, so the figure has to be the row.
    expect(realized.dom.classList.contains('is-column')).toBe(true);
    realized.dom.querySelector('img')!.dispatchEvent(new Event('load'));
    expect(realized.dom.classList.contains('is-column')).toBe(false);
    // And back to the column when the media loses its frame.
    expect(realized.update!(image({ path: '' }))).toBe(true);
    await flush();
    expect(realized.dom.classList.contains('is-column')).toBe(true);
  });

  it('keeps the column for a cropped image that was never resized', async () => {
    const crop = { x: 0, y: 0, w: 0.5, h: 0.5, aspect: 1 };
    const { realized } = mountImage({ path: 'aaaa.png', crop });
    realized.dom.querySelector('img')!.dispatchEvent(new Event('load'));
    // The frame is drawn at 100% here, which needs a column to be a fraction of.
    expect(realized.dom.classList.contains('is-column')).toBe(true);
    // A stored width makes the frame a definite size, so the figure hugs it again.
    expect(realized.update!(image({ path: 'aaaa.png', crop, width: 300 }))).toBe(true);
    expect(realized.dom.classList.contains('is-column')).toBe(false);
  });

  it('shows the image lazily with its stored width and alignment', () => {
    const { realized } = mountImage({ path: 'aaaa.png', width: 320, align: 'center' });
    const img = realized.dom.querySelector('img')!;
    expect(img.src).toContain('/api/notes/assets/aaaa.png');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('decoding')).toBe('async');
    expect(realized.dom.querySelector('.notes-image-frame')!.classList.contains('is-loading')).toBe(true);
    expect(img.style.width).toBe('320px');
    expect(realized.dom.getAttribute('data-align')).toBe('center');
    // The editable chrome hangs off the frame once the bytes are up.
    expect(realized.dom.querySelector('.notes-image-resize')).not.toBeNull();
  });

  it('shows a labeled missing card when the reference does not resolve', () => {
    const { realized } = mountImage({ path: 'attachment:cafe01:diagram.png' }, { url: () => null });
    const card = realized.dom.querySelector('.notes-image-card-missing')!;
    expect(card).not.toBeNull();
    // The human-recognizable filename out of the legacy reference, and the stored
    // reference itself stays untouched in the document.
    expect(card.querySelector('.notes-image-card-detail')!.textContent).toBe('diagram.png');
    expect(realized.dom.getAttribute('data-image')).toBe('attachment:cafe01:diagram.png');
  });

  it('offers a relink when the host says the file is gone', async () => {
    const { realized } = mountImage({ path: 'gone.png' }, { fault: () => Promise.resolve('missing') });
    realized.dom.querySelector('img')!.dispatchEvent(new Event('error'));
    await flush();
    const card = realized.dom.querySelector('.notes-image-card-missing')!;
    expect(card.getAttribute('role')).toBe('button');
  });

  it('never offers a relink for a load that failed for another reason', async () => {
    const { realized } = mountImage({ path: 'aaaa.png' }, { fault: () => Promise.resolve('unavailable') });
    realized.dom.querySelector('img')!.dispatchEvent(new Event('error'));
    await flush();
    expect(realized.dom.querySelector('.notes-image-card-missing')).toBeNull();
    const card = realized.dom.querySelector('.notes-image-card-unavailable')!;
    expect(card.getAttribute('role')).toBeNull();
    expect(card.querySelector('.notes-image-card-label')!.textContent).toBe('ImageUnavailable');
  });

  it('hides the editing chrome in a read-only view', async () => {
    const portals = createPortalRegistry();
    const { realized } = mountImage({ path: 'aaaa.png' }, { editable: false, portals });
    await flush();
    expect(realized.dom.querySelector('img')).not.toBeNull();
    expect(realized.dom.querySelector('.notes-image-resize')).toBeNull();
    expect(realized.dom.querySelector('.notes-image-chrome')).toBeNull();
    expect(portals.size).toBe(0);
  });

  it('reloads the bytes when the path changes and applies attrs in place otherwise', async () => {
    const { realized, loadCalls } = mountImage({ path: 'aaaa.png', width: 200 });
    await flush();
    expect(loadCalls).toEqual(['aaaa.png']);

    // Same path, new width: no refetch, the img is restyled in place.
    expect(realized.update!(image({ path: 'aaaa.png', width: 480 }))).toBe(true);
    expect(loadCalls).toEqual(['aaaa.png']);
    expect(realized.dom.querySelector('img')!.style.width).toBe('480px');

    // New path: a fresh fetch.
    expect(realized.update!(image({ path: 'bbbb.png' }))).toBe(true);
    await flush();
    expect(loadCalls).toEqual(['aaaa.png', 'bbbb.png']);
  });

  it('refuses an update to a different node type', () => {
    const { realized } = mountImage({ path: '' });
    const para = schema.nodes.paragraph.create(null, line('x'));
    expect(realized.update!(para)).toBe(false);
  });

  it('mounts the pill through the portal bridge, on the live frame', async () => {
    const portals = createPortalRegistry();
    const { realized } = mountImage({ path: 'aaaa.png' }, { portals });
    await flush();
    expect(portals.size).toBe(1);
    const mount = realized.dom.querySelector('.notes-image-chrome');
    expect(mount?.parentElement).toBe(realized.dom.querySelector('.notes-image-frame'));

    // A new window rebuilds the frame; the same mount has to end up on the new one rather than
    // being left behind on the old one or registered a second time.
    expect(realized.update!(image({ path: 'aaaa.png', crop: { x: 0, y: 0, w: 0.5, h: 1, aspect: 0.5 } }))).toBe(true);
    expect(portals.size).toBe(1);
    expect(realized.dom.querySelector('.notes-image-chrome')?.parentElement).toBe(
      realized.dom.querySelector('.notes-image-frame'),
    );

    // And a block whose media goes back to a card has nothing to hang the pill on.
    expect(realized.update!(image({ path: '' }))).toBe(true);
    await flush();
    expect(portals.size).toBe(0);

    realized.destroy!();
    expect(portals.size).toBe(0);
  });

  it('draws no pill where there is no React tree to portal into', async () => {
    const { realized } = mountImage({ path: 'aaaa.png' });
    await flush();
    expect(realized.dom.querySelector('.notes-image-chrome')).toBeNull();
    expect(realized.dom.querySelector('.notes-image-resize')).not.toBeNull();
  });

  it('selects the block on a press on the picture and takes focus back', async () => {
    // A sid, because the selection is a set of them and a block without one is not selectable.
    const { realized, dispatched, focusCount } = mountImage({ path: 'aaaa.png', sid: 's1' });
    await flush();
    const img = realized.dom.querySelector('img')!;
    img.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    expect(dispatched).toHaveLength(1);
    expect(focusCount()).toBe(1);
  });

  it('leaves the selection alone on a secondary press, and still names the block it landed on', async () => {
    const { realized, dispatched, focusCount } = mountImage({ path: 'aaaa.png', sid: 's1' });
    await flush();
    // The slot is module state, so anything a previous test armed would answer for this one.
    takeImagePress();
    const img = realized.dom.querySelector('img')!;
    img.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    // Asking what a picture can do is not choosing it: nothing is selected and nothing is focused.
    expect(dispatched).toHaveLength(0);
    expect(focusCount()).toBe(0);
    // The menu reads the press instead, so it still knows which picture was pressed.
    expect(takeImagePress()?.sid).toBe('s1');
  });

  it('cancels the caret and the native drag a press on the picture would otherwise start', async () => {
    const { realized } = mountImage({ path: 'aaaa.png' });
    await flush();
    const img = realized.dom.querySelector('img')!;
    expect(img.draggable).toBe(false);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    img.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });

  it('leaves the placeholder card on click to pick, with no selection of its own', () => {
    const { realized, dispatched } = mountImage({ path: '' });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;
    card.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    card.dispatchEvent(press);
    expect(dispatched).toHaveLength(0);
    expect(press.defaultPrevented).toBe(false);
  });

  it('fills the block from a picture dropped on the placeholder, not a new block beside it', async () => {
    const uploads = recordingUploads();
    const { realized, currentState } = mountImage({ path: '' }, { upload: uploads.upload });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;
    // The editor listens above the figure; a drop the card took must never reach it.
    let reachedEditor = false;
    realized.dom.addEventListener('drop', () => {
      reachedEditor = true;
    });

    const drop = dragEvent('drop', [png('one.png')]);
    card.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(true);
    expect(reachedEditor).toBe(false);
    expect(uploads.given.map((file) => file.name)).toEqual(['one.png']);

    await settle();
    expect(currentState().doc.childCount).toBe(1);
    expect(currentState().doc.firstChild!.attrs.path).toBe('asset-1');
  });

  it('sends the further files of one drop on as blocks below, one upload each', async () => {
    const uploads = recordingUploads();
    const { realized, currentState } = mountImage({ path: '' }, { upload: uploads.upload });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;

    card.dispatchEvent(dragEvent('drop', [png('first.png'), png('second.png'), png('third.png')]));
    expect(uploads.given.map((file) => file.name)).toEqual(['first.png', 'second.png', 'third.png']);

    await settle();
    const doc = currentState().doc;
    expect(doc.childCount).toBe(3);
    expect(doc.child(0).attrs.path).toBe('asset-1');
    expect(doc.child(1).type.name).toBe('image');
    expect(doc.child(1).attrs.path).toBe('asset-2');
    expect(doc.child(2).attrs.path).toBe('asset-3');
  });

  it('relinks a missing picture from a dropped file', async () => {
    const uploads = recordingUploads();
    const { realized, currentState } = mountImage(
      { path: 'gone.png' },
      { url: () => null, upload: uploads.upload },
    );
    await flush();
    const card = realized.dom.querySelector('.notes-image-card-missing')!;
    card.dispatchEvent(dragEvent('drop', [png('found.png')]));
    await settle();
    expect(currentState().doc.firstChild!.attrs.path).toBe('asset-1');
  });

  it('marks the card while a file drag is over it and clears the mark when the drag leaves', () => {
    const { realized } = mountImage({ path: '' });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;

    const enter = dragEvent('dragenter', []);
    card.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(card.classList.contains('is-drop-target')).toBe(true);

    // Into a child and back out again: one leave against two enters keeps the mark.
    card.dispatchEvent(dragEvent('dragenter', []));
    card.dispatchEvent(dragEvent('dragleave', []));
    expect(card.classList.contains('is-drop-target')).toBe(true);
    card.dispatchEvent(dragEvent('dragleave', []));
    expect(card.classList.contains('is-drop-target')).toBe(false);

    const over = dragEvent('dragover', []);
    card.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
  });

  it('leaves a drag that carries no files, and a drop with no picture in it, to the editor', () => {
    const uploads = recordingUploads();
    const { realized } = mountImage({ path: '' }, { upload: uploads.upload });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;

    const textDrag = new Event('dragenter', { bubbles: true, cancelable: true });
    Object.defineProperty(textDrag, 'dataTransfer', { value: { files: [], types: ['text/plain'] } });
    card.dispatchEvent(textDrag);
    expect(textDrag.defaultPrevented).toBe(false);
    expect(card.classList.contains('is-drop-target')).toBe(false);

    const drop = dragEvent('drop', [new File([new Uint8Array([1])], 'notes.txt', { type: 'text/plain' })]);
    card.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(false);
    expect(uploads.given).toHaveLength(0);
  });

  it('takes no drops in a read-only view', () => {
    const uploads = recordingUploads();
    const { realized } = mountImage({ path: '' }, { editable: false, upload: uploads.upload });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;
    const drop = dragEvent('drop', [png('one.png')]);
    card.dispatchEvent(drop);
    expect(drop.defaultPrevented).toBe(false);
    expect(uploads.given).toHaveLength(0);
  });

  it('clips an empty caption and keeps one that has text', () => {
    expect(mountImage({ path: 'aaaa.png' }).realized.dom.getAttribute('data-caption')).toBe('hidden');
    const written = mountImage({ path: 'aaaa.png' }, { caption: 'Figure 1' });
    expect(written.realized.dom.getAttribute('data-caption')).toBe('shown');
  });

  it('lends the caption switch out under the block sid, and takes it back on destroy', () => {
    const mounted = mountImage({ path: 'aaaa.png', sid: 's1' });
    const reveal = captionRevealFor(mounted.view, 's1');
    expect(reveal).not.toBeNull();
    expect(reveal?.visible()).toBe(false);

    reveal?.toggle();
    expect(mounted.realized.dom.getAttribute('data-caption')).toBe('shown');
    expect(reveal?.visible()).toBe(true);

    mounted.realized.destroy!();
    expect(captionRevealFor(mounted.view, 's1')).toBeNull();
  });

  it('takes the text with it when the caption is turned off, as one undo step', () => {
    const mounted = mountImage({ path: 'aaaa.png', sid: 's2' }, { caption: 'Figure 1' });
    const reveal = captionRevealFor(mounted.view, 's2');
    expect(reveal?.visible()).toBe(true);

    reveal?.toggle();
    expect(mounted.dispatched).toHaveLength(1);
    expect(mounted.currentState().doc.firstChild!.textContent).toBe('');
    expect(mounted.realized.dom.getAttribute('data-caption')).toBe('hidden');
    expect(reveal?.visible()).toBe(false);
  });

  it('commits a resize drag as one transaction with the released width', async () => {
    const { realized, dispatched, currentState } = mountImage({ path: 'aaaa.png' });
    await flush();
    const pill = realized.dom.querySelector('.notes-image-resize')!;
    // jsdom draws nothing, so the drag starts from width 0 and the clamp floor applies.
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 180 }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 260 }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 260 }));
    expect(dispatched).toHaveLength(1);
    expect(currentState().doc.firstChild!.attrs.width).toBe(160);
  });

  it('takes the drag ceiling from the column, not from the figure hugging the picture', async () => {
    const { realized, currentState } = mountImage({ path: 'aaaa.png' });
    await flush();
    const column = document.createElement('div');
    column.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    column.appendChild(realized.dom);
    document.body.appendChild(column);
    // The figure is only as wide as its picture now, so a ceiling read off it would be the width
    // the drag started from and the picture could never be grown.
    realized.dom.getBoundingClientRect = () => new DOMRect(0, 0, 240, 100);

    const pill = realized.dom.querySelector('.notes-image-resize')!;
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 1100 }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 1100 }));
    expect(currentState().doc.firstChild!.attrs.width).toBe(600);
    column.remove();
  });

  it('restores the stored width when the drag is cancelled', async () => {
    const { realized, dispatched } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const pill = realized.dom.querySelector('.notes-image-resize')!;
    const img = realized.dom.querySelector('img')!;
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400 }));
    window.dispatchEvent(new MouseEvent('pointercancel', {}));
    expect(dispatched).toHaveLength(0);
    expect(img.style.width).toBe('300px');
  });

  it('restores the stored width when the window loses focus mid drag', async () => {
    const { realized, dispatched } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const pill = realized.dom.querySelector('.notes-image-resize')!;
    const img = realized.dom.querySelector('img')!;
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400 }));
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 400 }));
    expect(dispatched).toHaveLength(0);
    expect(img.style.width).toBe('300px');
  });

  it('restores the stored width when Escape ends the drag', async () => {
    const { realized, dispatched } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const pill = realized.dom.querySelector('.notes-image-resize')!;
    const img = realized.dom.querySelector('img')!;
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400 }));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 400 }));
    expect(dispatched).toHaveLength(0);
    expect(img.style.width).toBe('300px');
  });

  it('draws a grip inside each side edge and steps the width from the keys', async () => {
    const { realized, currentState } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const pills = realized.dom.querySelectorAll<HTMLElement>('.notes-image-resize');
    expect(pills).toHaveLength(2);
    expect(pills[0].getAttribute('role')).toBe('slider');
    const img = realized.dom.querySelector('img')!;
    // jsdom measures nothing, so the step reads the committed width through the frame.
    img.getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
    pills[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(currentState().doc.firstChild!.attrs.width).toBe(315);
  });

  it('shows the width as a share of the column and ticks it on a preset', async () => {
    useI18nStore.setState({ bundle: { NotesEditor: { ImageSizeFormat: '{0}%' } } });
    const { realized } = mountImage({ path: 'aaaa.png', width: 240 });
    await flush();
    const column = document.createElement('div');
    column.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    column.appendChild(realized.dom);
    document.body.appendChild(column);
    const img = realized.dom.querySelector('img')!;
    img.getBoundingClientRect = () => new DOMRect(0, 0, 240, 100);
    const readout = realized.dom.querySelector('.notes-image-readout')!;
    const pill = realized.dom.querySelector('.notes-image-resize')!;

    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 305 }));
    expect(readout.textContent).toBe('75%');
    expect(readout.classList.contains('is-snapped')).toBe(true);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 260 }));
    expect(readout.textContent).toBe('67%');
    expect(readout.classList.contains('is-snapped')).toBe(false);
    window.dispatchEvent(new MouseEvent('pointercancel', {}));
    column.remove();
    useI18nStore.setState({ bundle: {} });
  });

  it('only starts a resize from the primary button', async () => {
    const { realized, dispatched } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const pill = realized.dom.querySelector('.notes-image-resize')!;
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, button: 2, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 400 }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 400 }));
    expect(dispatched).toHaveLength(0);
  });

  it('steps a grip by a share of the column and refreshes what it reports', async () => {
    const { realized, currentState } = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const column = document.createElement('div');
    column.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
    column.appendChild(realized.dom);
    document.body.appendChild(column);
    realized.dom.querySelector('img')!.getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
    const pill = realized.dom.querySelector<HTMLElement>('.notes-image-resize[data-side="right"]')!;
    pill.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(currentState().doc.firstChild!.attrs.width).toBe(330);
    expect(pill.getAttribute('aria-valuenow')).toBe('50');
    column.remove();
  });

  it('turns the placeholder row into Drop to add and back', () => {
    useI18nStore.setState({ bundle: { NotesEditor: { ImageEditorDropToAdd: 'Drop to add', ImagePlaceholder: 'Add' } } });
    const { realized } = mountImage({ path: '' });
    const card = realized.dom.querySelector('.notes-image-card-placeholder')!;
    const label = card.querySelector('.notes-image-card-label')!;
    expect(card.querySelectorAll('svg')).toHaveLength(2);
    card.dispatchEvent(dragEvent('dragenter', []));
    expect(card.classList.contains('is-drop-target')).toBe(true);
    expect(label.textContent).toBe('Drop to add');
    card.dispatchEvent(dragEvent('dragleave', []));
    expect(card.classList.contains('is-drop-target')).toBe(false);
    expect(label.textContent).toBe('Add');
    useI18nStore.setState({ bundle: {} });
  });

  it('marks the row failed after an import that did not work', async () => {
    const { realized } = mountImage({ path: '' }, { upload: () => Promise.reject(new Error('no')) });
    realized.dom.querySelector('.notes-image-card-placeholder')!.dispatchEvent(dragEvent('drop', [png('one.png')]));
    await flush();
    expect(realized.dom.querySelector('.notes-image-card-placeholder')!.classList.contains('is-failed')).toBe(true);
  });

  it('opens the caption from the chip, never closes it or clears it, and leaves the tab order once open', async () => {
    const { realized, currentState } = mountImage({ path: 'aaaa.png' });
    await flush();
    const chip = realized.dom.querySelector<HTMLButtonElement>('.notes-image-caption-add')!;
    expect(chip.tabIndex).toBe(0);
    chip.click();
    expect(realized.dom.getAttribute('data-caption')).toBe('shown');
    expect(chip.tabIndex).toBe(-1);
    chip.click();
    expect(realized.dom.getAttribute('data-caption')).toBe('shown');

    const withText = mountImage({ path: 'aaaa.png' }, { caption: 'Figure 1' });
    await flush();
    withText.realized.dom.querySelector<HTMLButtonElement>('.notes-image-caption-add')!.click();
    expect(withText.currentState().doc.firstChild!.textContent).toBe('Figure 1');
    expect(currentState().doc.firstChild!.textContent).toBe('');
  });

  it('owns the media and its own attribute writes, never the caption', () => {
    const { realized } = mountImage({ path: '' });
    const media = realized.dom.querySelector('.notes-image-media')!;
    const attrOnFigure = { type: 'attributes', target: realized.dom } as unknown as MutationRecord;
    const insideMedia = { type: 'childList', target: media } as unknown as MutationRecord;
    const inCaption = { type: 'characterData', target: realized.contentDOM! } as unknown as MutationRecord;
    const selection = { type: 'selection', target: realized.contentDOM! } as const;
    expect(realized.ignoreMutation!(attrOnFigure)).toBe(true);
    expect(realized.ignoreMutation!(insideMedia)).toBe(true);
    expect(realized.ignoreMutation!(inCaption)).toBe(false);
    expect(realized.ignoreMutation!(selection)).toBe(false);
  });

  it('draws a crop as a shaped frame with the source offset behind it', async () => {
    // A window a quarter wide and an eighth tall, offset a quarter across and half down.
    const crop = { x: 0.25, y: 0.5, w: 0.25, h: 0.125, aspect: 2 };
    const { realized } = mountImage({ path: 'aaaa.png', crop });
    await flush();

    const frame = realized.dom.querySelector('.notes-image-frame') as HTMLElement;
    expect(frame.classList.contains('is-cropped')).toBe(true);
    // The CSSOM normalizes a bare ratio to its two-part form.
    expect(frame.style.aspectRatio).toBe('2 / 1');
    // Never resized, so the frame takes the column, matching the PDF export.
    expect(frame.style.width).toBe('100%');

    const img = realized.dom.querySelector('img')!;
    expect(img.style.width).toBe('400%');
    expect(img.style.height).toBe('800%');
    expect(img.style.left).toBe('-100%');
    expect(img.style.top).toBe('-400%');
  });

  it('writes a stored width to the frame under a crop and to the image without one', async () => {
    const cropped = mountImage({ path: 'aaaa.png', width: 300, crop: { x: 0, y: 0, w: 0.5, h: 0.5, aspect: 1 } });
    await flush();
    const frame = cropped.realized.dom.querySelector('.notes-image-frame') as HTMLElement;
    expect(frame.style.width).toBe('300px');
    // The inner layer's size belongs to the window; a px width there would move the crop.
    expect(cropped.realized.dom.querySelector('img')!.style.width).toBe('200%');

    const plain = mountImage({ path: 'aaaa.png', width: 300 });
    await flush();
    const plainFrame = plain.realized.dom.querySelector('.notes-image-frame') as HTMLElement;
    expect(plainFrame.classList.contains('is-cropped')).toBe(false);
    expect(plainFrame.style.width).toBe('');
    expect(plain.realized.dom.querySelector('img')!.style.width).toBe('300px');
  });

  it('resizes the frame, not the image, when there is a crop', async () => {
    const crop = { x: 0, y: 0, w: 0.5, h: 0.5, aspect: 1 };
    const { realized, dispatched, currentState } = mountImage({ path: 'aaaa.png', crop });
    await flush();
    const frame = realized.dom.querySelector('.notes-image-frame') as HTMLElement;
    const img = realized.dom.querySelector('img')!;

    const pill = realized.dom.querySelector('.notes-image-resize')!;
    // jsdom draws nothing, so the drag starts from width 0 and the clamp floor applies.
    pill.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 340 }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 340 }));

    expect(dispatched).toHaveLength(1);
    expect(currentState().doc.firstChild!.attrs.width).toBe(240);
    expect(frame.style.width).toBe('240px');
    expect(img.style.width).toBe('200%');
  });

  it('rebuilds the media for a new crop without refetching the bytes', async () => {
    const { realized, loadCalls } = mountImage({ path: 'aaaa.png' });
    await flush();
    expect(realized.dom.querySelector('.notes-image-frame')!.classList.contains('is-cropped')).toBe(false);

    const crop = { x: 0, y: 0, w: 0.5, h: 1, aspect: 0.5 };
    expect(realized.update!(image({ path: 'aaaa.png', crop }))).toBe(true);
    expect(loadCalls).toEqual(['aaaa.png']);
    expect(realized.dom.querySelector('.notes-image-frame')!.classList.contains('is-cropped')).toBe(true);
    expect(realized.dom.querySelector('img')!.style.width).toBe('200%');

    // Same window again: nothing is rebuilt, so the element identity survives.
    const before = realized.dom.querySelector('img');
    expect(realized.update!(image({ path: 'aaaa.png', crop: { ...crop }, width: 200 }))).toBe(true);
    expect(realized.dom.querySelector('img')).toBe(before);

    expect(realized.update!(image({ path: 'aaaa.png' }))).toBe(true);
    expect(realized.dom.querySelector('.notes-image-frame')!.classList.contains('is-cropped')).toBe(false);
    expect(loadCalls).toEqual(['aaaa.png']);
  });

  it('drops a stale fault answer that arrives after the path moved on', async () => {
    const answers: Array<(fault: 'missing') => void> = [];
    const { realized } = mountImage(
      { path: 'aaaa.png' },
      {
        fault: () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
      },
    );
    realized.dom.querySelector('img')!.dispatchEvent(new Event('error'));
    realized.update!(image({ path: 'bbbb.png' }));
    answers[0]('missing');
    await flush();
    expect(realized.dom.querySelector('.notes-image-card-missing')).toBeNull();
    expect(realized.dom.querySelector('img')!.src).toContain('/api/notes/assets/bbbb.png');
  });
});
