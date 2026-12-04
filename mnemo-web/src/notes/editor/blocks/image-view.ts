import { createElement } from 'react';
import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { AssetFault, RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import type { ImageCrop } from '@/components/ui/image-editor/geometry';
import { readCrop } from '../../model/image-crop';
import { getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
import { applyGrip, gripIntent } from '../../selection/grip-selection';
import { asOwnUndoStep } from '../history';
import { pressBlockDrag } from '../chrome/block-drag-bridge';
import { recordImagePress } from '../chrome/image-press';
import { imageFiles, uploadAndInsert } from '../pipeline/image-clipboard';
import { mountPortalNodeView, type PortalNodeView } from '../view/portal-registry';
import { ImageChrome } from './ImageChrome';
import { registerCaptionReveal } from './image-caption-reveal';
import { imageColumnWidth } from './image-column';
import {
  clampImageWidth,
  imageAlignOf,
  imagePathOf,
  imageWidthOf,
  MIN_IMAGE_WIDTH,
} from './image-attrs';
import { resizeImageWidth, steppedImageWidth, type ResizeSide } from './image-resize';
import { lineText } from './shared';
import { trackDrag } from '../floating/drag-gesture';
import { editorText } from '../editor-text';
import { blockLocal, blockPin } from '../windowing/view-state';

const ROOT = 'notes-image';

const ACCEPTED_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/bmp';

function percent(width: number, column: number): string {
  if (column <= 0) return `${String(Math.round(width))}px`;
  return editorText('ImageSizeFormat').replace('{0}', String(Math.round((width / column) * 100)));
}

function cropOf(node: PMNode): ImageCrop | null {
  return readCrop(node.attrs.crop);
}

function sameCrop(a: ImageCrop | null, b: ImageCrop | null): boolean {
  if (a === null || b === null) return a === b;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h && a.aspect === b.aspect;
}

function applyCropLayout(img: HTMLImageElement, crop: ImageCrop): void {
  img.style.width = `${String(100 / crop.w)}%`;
  img.style.height = `${String(100 / crop.h)}%`;
  img.style.left = `${String((-crop.x * 100) / crop.w)}%`;
  img.style.top = `${String((-crop.y * 100) / crop.h)}%`;
}

function displayNameOf(path: string): string {
  if (path.startsWith('attachment:')) {
    const name = path.split(':')[2];
    if (name) return name;
  }
  const segments = path.split(/[\\/]/);
  return segments[segments.length - 1] || path;
}

function svgIcon(paths: readonly string[], viewBox: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
  }
  return svg;
}

function imageIcon(): SVGSVGElement {
  return svgIcon(
    [
      'M2 3.5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z',
      'M1 12l4.2-4.2a1 1 0 0 1 1.4 0L11 12.2l2.3-2.3a1 1 0 0 1 1.4 0L17 12.2',
      'M6.5 7.25a.75.75 0 1 0 0-1.5a.75.75 0 0 0 0 1.5Z',
    ],
    '0 0 18 18',
  );
}

function dropIcon(): SVGSVGElement {
  return svgIcon(['M9 2.5v8.5', 'M5.5 7.75 9 11.25l3.5-3.5', 'M3 14.5h12'], '0 0 18 18');
}

function tickIcon(): SVGSVGElement {
  return svgIcon(['M3.5 9.5 7.25 13 14.5 5'], '0 0 18 18');
}

export function imageView(args: RealizedBlockViewArgs<Record<string, unknown>>): RealizedBlockView {
  const { view, services } = args;

  // Only the media row is marked uneditable because an uneditable figure takes the caption too.
  const dom = document.createElement('figure');
  dom.className = ROOT;

  const media = document.createElement('div');
  media.className = `${ROOT}-media`;
  media.setAttribute('contenteditable', 'false');
  dom.appendChild(media);

  const caption = document.createElement('div');
  caption.className = `${ROOT}-caption`;
  if (view.editable) caption.dataset.placeholder = editorText('ImageCaptionPlaceholder');
  dom.appendChild(caption);

  let shownPath = imagePathOf(args.node);
  let shownCrop = cropOf(args.node);
  let frameEl: HTMLElement | null = null;
  let readoutEl: HTMLElement | null = null;
  let readoutText: HTMLElement | null = null;
  let captionAddEl: HTMLButtonElement | null = null;
  let imgEl: HTMLImageElement | null = null;
  let url: string | null = null;
  let uploading = false;
  let uploadFailed = false;
  let fault: AssetFault | null = null;
  let destroyed = false;
  let stopResize: (() => void) | null = null;
  /** Drops a fault answer that arrives after the path changed. */
  let loadToken = 0;
  let chrome: PortalNodeView | null = null;
  /** Presentation only and not stored so a reloaded note starts with empty captions hidden. Kept by block so a rebuilt view shows the same. */
  const local = blockLocal(view, String(args.node.attrs.sid ?? ''), 'image', () => ({ captionOpen: false }));
  let captionHadCaret = false;
  let captionSid = '';
  let releaseCaption: (() => void) | null = null;
  const pin = blockPin(view, 'image');

  /** An upload, a failed upload and a resize in progress live in this view, so the block stays live while one is active. */
  function syncPin(): void {
    pin.sync(String(currentNode.attrs.sid ?? ''), uploading || uploadFailed || stopResize !== null);
  }

  /** Uses the live position because the node captured at build goes stale. */
  function liveNode(): { pos: number; node: PMNode } | null {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    return node && node.type === args.node.type ? { pos, node } : null;
  }

  function commitAttrs(patch: Record<string, unknown>): void {
    const live = liveNode();
    if (!live) return;
    view.dispatch(
      asOwnUndoStep(view.state.tr.setNodeMarkup(live.pos, undefined, { ...live.node.attrs, ...patch })),
    );
  }

  function caretInside(pos: number, node: PMNode): boolean {
    const selection = view.state.selection;
    return selection.from > pos && selection.to < pos + node.nodeSize;
  }

  /** An edit reaches the document before this view. The live node is therefore read. */
  function captionVisible(): boolean {
    return local.captionOpen || lineText(liveNode()?.node ?? currentNode).length > 0;
  }

  /** A caption with text always shows since content is never hidden. */
  function syncCaption(pos: number, node: PMNode): void {
    const caret = caretInside(pos, node);
    const hasText = lineText(node).length > 0;
    if (local.captionOpen && captionHadCaret && !caret && !hasText) local.captionOpen = false;
    captionHadCaret = caret;
    dom.setAttribute('data-caption', local.captionOpen || hasText ? 'shown' : 'hidden');
    syncCaptionAdd();
  }

  function syncCaptionAdd(): void {
    if (!captionAddEl) return;
    const shown = dom.getAttribute('data-caption') === 'shown';
    captionAddEl.tabIndex = shown ? -1 : 0;
    captionAddEl.setAttribute('aria-hidden', shown ? 'true' : 'false');
  }

  function openCaption(): void {
    if (!captionVisible()) toggleCaption();
  }

  function focusCaption(): void {
    const live = liveNode();
    if (!live) return;
    // The caption line starts one position in. The block position is not a valid caret position.
    const selection = TextSelection.near(view.state.doc.resolve(live.pos + 1), 1);
    view.dispatch(view.state.tr.setSelection(selection));
    view.focus();
  }

  function clearCaption(): void {
    const live = liveNode();
    if (!live) return;
    const from = live.pos + 2;
    const to = live.pos + live.node.nodeSize - 2;
    if (to <= from) return;
    view.dispatch(asOwnUndoStep(view.state.tr.delete(from, to)));
  }

  function toggleCaption(): void {
    if (captionVisible()) {
      local.captionOpen = false;
      clearCaption();
    } else {
      local.captionOpen = true;
      // Focus moves a frame later so the menu has closed and handed focus back first.
      requestAnimationFrame(focusCaption);
    }
    const live = liveNode();
    if (live) syncCaption(live.pos, live.node);
  }

  function openPicker(): void {
    if (!view.editable || uploading) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPTED_TYPES;
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) upload(file);
    };
    input.click();
  }

  function upload(file: File): void {
    uploading = true;
    uploadFailed = false;
    renderMedia();
    services.uploadAsset(file).then(
      (assetId) => {
        uploading = false;
        if (destroyed) return;
        // A position that is gone drops the upload and the sweep collects the file.
        commitAttrs({ path: assetId });
        renderMedia();
      },
      () => {
        uploading = false;
        if (destroyed) return;
        uploadFailed = true;
        renderMedia();
      },
    );
  }

  function card(kind: 'placeholder' | 'missing' | 'unavailable', label: string, detail?: string): HTMLElement {
    const el = document.createElement('div');
    el.className = `${ROOT}-card ${ROOT}-card-${kind}`;
    el.appendChild(imageIcon());
    const text = document.createElement('span');
    text.className = `${ROOT}-card-label`;
    text.textContent = label;
    el.appendChild(text);
    if (detail) {
      const hint = document.createElement('span');
      hint.className = `${ROOT}-card-detail`;
      hint.textContent = detail;
      el.appendChild(hint);
    }
    if (kind !== 'unavailable') {
      el.setAttribute('role', 'button');
      el.addEventListener('click', openPicker);
      if (view.editable) el.insertBefore(dropIcon(), text);
      attachDropTarget(el, label);
    }
    return el;
  }

  /** A counter rather than a flag since enter and leave fire across child elements. */
  function attachDropTarget(el: HTMLElement, label: string): void {
    if (!view.editable) return;
    const text = el.querySelector(`.${ROOT}-card-label`);
    let over = 0;
    const carriesFiles = (event: DragEvent): boolean =>
      Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const clear = (): void => {
      over = 0;
      el.classList.remove('is-drop-target');
      if (text) text.textContent = label;
    };
    el.addEventListener('dragenter', (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      over += 1;
      el.classList.add('is-drop-target');
      if (text) text.textContent = editorText('ImageEditorDropToAdd');
    });
    el.addEventListener('dragover', (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    el.addEventListener('dragleave', () => {
      over = Math.max(0, over - 1);
      if (over === 0) clear();
    });
    el.addEventListener('drop', (event) => {
      clear();
      const files = imageFiles(event.dataTransfer);
      if (files.length === 0) return;
      // Stopped so the editor's own drop handler does not also insert them as blocks.
      event.preventDefault();
      event.stopPropagation();
      // The drop is swallowed so the picture does not become a stray block.
      if (uploading) return;
      const [first, ...rest] = files;
      upload(first);
      const live = liveNode();
      if (rest.length > 0 && live) uploadAndInsert(view, services, rest, live.pos + live.node.nodeSize);
    });
  }

  /** Rendered with React so anchored menus can flip near the window edge. */
  function renderChrome(node: PMNode): void {
    const registry = services.registry;
    if (!view.editable || !services.portals || !registry || frameEl === null) return;
    const element = createElement(ImageChrome, {
      view,
      registry,
      services,
      node,
      getPos: args.getPos,
      onAlign: (align: string) => {
        if (imageAlignOf(currentNode) !== align) commitAttrs({ align });
      },
    });
    if (chrome) chrome.update(element);
    else {
      chrome = mountPortalNodeView(services.portals, element, {
        className: `${ROOT}-chrome`,
        near: dom,
      });
    }
    // The frame is rebuilt on a window or reference change. The mount therefore moves onto it.
    if (chrome.dom.parentNode !== frameEl) frameEl.appendChild(chrome.dom);
  }

  function buildChrome(frame: HTMLElement): void {
    if (!view.editable) return;
    for (const side of ['right', 'left'] as const) frame.appendChild(buildPill(side));
    const readout = document.createElement('div');
    readout.className = `${ROOT}-readout`;
    readout.setAttribute('aria-hidden', 'true');
    readoutText = document.createElement('span');
    readout.append(readoutText, tickIcon());
    frame.appendChild(readout);
    readoutEl = readout;
    const add = document.createElement('button');
    add.type = 'button';
    add.className = `${ROOT}-caption-add`;
    add.textContent = editorText('ImageAddCaption');
    add.addEventListener('click', openCaption);
    frame.appendChild(add);
    captionAddEl = add;
    syncCaptionAdd();
    renderChrome(currentNode);
  }

  function buildPill(side: ResizeSide): HTMLElement {
    const pill = document.createElement('div');
    pill.className = `${ROOT}-resize`;
    pill.dataset.side = side;
    pill.tabIndex = 0;
    pill.setAttribute('role', 'slider');
    pill.setAttribute('aria-label', editorText(side === 'left' ? 'ImageResizeLeft' : 'ImageResizeRight'));
    pill.setAttribute('aria-valuemin', '0');
    pill.setAttribute('aria-valuemax', '100');
    const bar = document.createElement('span');
    bar.className = `${ROOT}-resize-bar`;
    pill.appendChild(bar);
    pill.addEventListener('pointerdown', (event) => {
      if (event.button === 0) startResize(event, side);
    });
    pill.addEventListener('focus', describePills);
    pill.addEventListener('pointerenter', describePills);
    pill.addEventListener('keydown', (event) => {
      const target = widthTarget(currentNode);
      if (!target) return;
      const column = imageColumnWidth(dom);
      const next = steppedImageWidth(event.key, side, target.getBoundingClientRect().width, column);
      if (next === null) return;
      event.preventDefault();
      if (Math.abs(next - target.getBoundingClientRect().width) >= 1) commitAttrs({ width: next });
      describePills();
    });
    return pill;
  }

  function describePills(): void {
    const target = widthTarget(currentNode);
    if (!target || !frameEl) return;
    const column = imageColumnWidth(dom);
    const now = target.getBoundingClientRect().width;
    const share = (px: number): string => String(column > 0 ? Math.round((px / column) * 100) : 0);
    for (const pill of frameEl.querySelectorAll(`.${ROOT}-resize`)) {
      pill.setAttribute('aria-valuenow', share(now));
      pill.setAttribute('aria-valuemin', share(MIN_IMAGE_WIDTH));
    }
  }

  /**
   * A secondary press changes nothing so a right-click keeps a multi-block selection.
   * The press is not stopped because the menu snapshot needs to see it.
   */
  function onMediaPointerDown(event: PointerEvent): void {
    if (!view.editable) return;
    const live = liveNode();
    if (!live) return;

    // Recorded for any button so the menu opens on the block it was pressed on.
    recordImagePress({ pos: live.pos, sid: String(live.node.attrs.sid ?? '') });

    if (event.button !== 0) return;

    const registry = services.registry;
    if (registry) {
      const current = getBlockSelection(view.state);
      const next = applyGrip(view.state.doc, registry, current, live.pos, live.node, gripIntent(event));
      if (next !== current) setBlockSelection(view, next);
    }
    view.focus();
    pressBlockDrag(view, event, live.pos);
  }

  /** Under a crop the img is sized by the window. A width there would move the crop. */
  function widthTarget(node: PMNode): HTMLElement | null {
    if (imgEl === null) return null;
    return cropOf(node) !== null ? frameEl : imgEl;
  }

  function startResize(event: PointerEvent, side: ResizeSide): void {
    const target = widthTarget(currentNode);
    if (!target || !view.editable) return;
    event.preventDefault();

    const startWidth = target.getBoundingClientRect().width;
    const startX = event.clientX;
    // The figure is only as wide as the picture so the column is needed as the drag limit.
    const column = imageColumnWidth(dom);
    const centred = imageAlignOf(currentNode) === 'center';

    const widthAt = (clientX: number, free: boolean) =>
      resizeImageWidth({ startWidth, dx: clientX - startX, side, centred, column, free });

    const show = (width: number, snapped: boolean): void => {
      // The model is left alone until release so the drag stays smooth.
      target.style.width = `${width}px`;
      if (readoutText) readoutText.textContent = percent(width, column);
      readoutEl?.classList.toggle('is-snapped', snapped);
    };

    const onMove = (move: PointerEvent) => {
      const next = widthAt(move.clientX, move.shiftKey);
      show(next.width, next.snapped);
    };
    const finishResize = () => {
      stopResize = null;
      media.classList.remove('is-resizing');
      syncPin();
    };
    const stopDrag = trackDrag({
      move: onMove,
      grabbing: event.pointerId,
      abort: () => {
        finishResize();
        applyDimensions(currentNode);
      },
      end: (up) => {
        finishResize();
        const finalWidth = widthAt(up.clientX, up.shiftKey).width;
        if (Math.abs(finalWidth - startWidth) < 1) {
          applyDimensions(currentNode);
          return;
        }
        commitAttrs({ width: finalWidth });
      },
    });

    stopResize = () => {
      stopDrag();
      finishResize();
    };
    media.classList.add('is-resizing');
    syncPin();
    if (readoutText) readoutText.textContent = percent(startWidth, column);
    readoutEl?.classList.remove('is-snapped');
  }

  function applyDimensions(node: PMNode): void {
    const img = imgEl;
    if (!img) return;
    const width = imageWidthOf(node);
    const stored = width > 0 ? `${clampImageWidth(width)}px` : null;
    const crop = cropOf(node);

    if (crop !== null && frameEl !== null) {
      frameEl.style.aspectRatio = String(crop.aspect);
      // A ratio alone cannot give a height so an unresized crop takes the column as the PDF export does.
      frameEl.style.width = stored ?? '100%';
      applyCropLayout(img, crop);
    } else if (stored !== null) {
      img.style.width = stored;
    } else {
      img.style.removeProperty('width');
    }

    img.alt = lineText(node);
  }

  /** A fraction of a shrink-to-fit box is nothing so states with no picture take the column. */
  function syncColumnSpan(node: PMNode): void {
    const columnWide =
      frameEl === null ||
      frameEl.classList.contains('is-loading') ||
      (cropOf(node) !== null && imageWidthOf(node) <= 0);
    dom.classList.toggle('is-column', columnWide);
  }

  function renderMedia(): void {
    media.replaceChildren();
    captionAddEl = null;
    frameEl = null;
    imgEl = null;
    drawMedia();
    syncColumnSpan(currentNode);
    if (frameEl === null) {
      chrome?.destroy();
      chrome = null;
    }
    syncPin();
  }

  function drawMedia(): void {
    const path = imagePathOf(currentNode);

    if (uploading) {
      const el = card('placeholder', editorText('ImageImporting'));
      el.classList.add('is-busy');
      media.appendChild(el);
      return;
    }
    if (path.length === 0) {
      const row = card('placeholder', editorText(uploadFailed ? 'ImageImportFailed' : 'ImagePlaceholder'));
      if (uploadFailed) row.classList.add('is-failed');
      media.appendChild(row);
      return;
    }
    if (fault === 'unavailable') {
      media.appendChild(card('unavailable', editorText('ImageUnavailable'), displayNameOf(path)));
      return;
    }
    if (fault === 'missing' || url === null) {
      media.appendChild(
        card(
          'missing',
          editorText(view.editable ? 'ImageMissingRelink' : 'ImageMissing'),
          displayNameOf(path),
        ),
      );
      return;
    }

    const frame = document.createElement('div');
    frame.className = `${ROOT}-frame`;
    if (cropOf(currentNode) !== null) frame.classList.add('is-cropped');
    const img = document.createElement('img');
    img.setAttribute('loading', 'lazy');
    img.setAttribute('decoding', 'async');
    img.draggable = false;
    // A replaced img can still settle later so only the live one reports.
    const token = loadToken;
    img.addEventListener('load', () => {
      if (img !== imgEl) return;
      frame.classList.remove('is-loading');
      syncColumnSpan(currentNode);
    });
    img.addEventListener('error', () => {
      if (img === imgEl) reportFault(path, token);
    });
    img.src = url;
    if (view.editable) {
      img.addEventListener('pointerdown', onMediaPointerDown);
      // Mousedown would place a caret and start a native drag so it is cancelled here.
      img.addEventListener('mousedown', (event) => {
        event.preventDefault();
      });
    }
    frame.appendChild(img);
    if (!img.complete || img.naturalWidth === 0) frame.classList.add('is-loading');
    media.appendChild(frame);
    frameEl = frame;
    imgEl = img;
    applyDimensions(currentNode);
    buildChrome(frame);
  }

  function showPath(path: string): void {
    loadToken += 1;
    fault = null;
    url = path.length === 0 ? null : services.assetUrl(path);
    renderMedia();
  }

  function reportFault(path: string, token: number): void {
    void services.assetFault(path).then((answer) => {
      if (destroyed || token !== loadToken) return;
      fault = answer;
      renderMedia();
    });
  }

  // Handlers built once read this so they see live attrs and not the mount-time snapshot.
  let currentNode = args.node;

  /** Re-keyed on a sid change since the identity pass can give a block its sid after the view is built. */
  function syncCaptionReveal(node: PMNode): void {
    const sid = String(node.attrs.sid ?? '');
    if (sid === captionSid) return;
    releaseCaption?.();
    captionSid = sid;
    releaseCaption = registerCaptionReveal(view, sid, {
      visible: captionVisible,
      toggle: toggleCaption,
    });
  }

  function sync(node: PMNode): void {
    currentNode = node;
    dom.setAttribute('data-image', imagePathOf(node));
    dom.setAttribute('data-align', imageAlignOf(node));
    syncColumnSpan(node);
    syncCaptionReveal(node);
    syncPin();
    const pos = args.getPos();
    if (pos !== undefined) syncCaption(pos, node);
  }

  sync(args.node);
  showPath(shownPath);

  return {
    dom,
    contentDOM: caption,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      sync(node);
      const path = imagePathOf(node);
      const crop = cropOf(node);
      if (path !== shownPath) {
        shownPath = path;
        shownCrop = crop;
        uploadFailed = false;
        showPath(path);
      } else if (!sameCrop(crop, shownCrop)) {
        // The crop decides the media's shape. It is therefore rebuilt.
        // The URL is unchanged. Nothing is refetched.
        shownCrop = crop;
        renderMedia();
      } else {
        applyDimensions(node);
        renderChrome(node);
      }
      return true;
    },
    stopEvent(event) {
      return event.target instanceof Element && event.target.closest(`.${ROOT}-resize, .${ROOT}-caption-add`) !== null;
    },
    ignoreMutation(mutation) {
      // Caption edits must reach the editor.
      if (mutation.type === 'selection') return false;
      if (caption.contains(mutation.target)) return false;
      // Otherwise the resize preview would tear the view down mid-drag.
      return true;
    },
    destroy() {
      destroyed = true;
      stopResize?.();
      releaseCaption?.();
      pin.release();
      chrome?.destroy();
      chrome = null;
    },
  };
}
