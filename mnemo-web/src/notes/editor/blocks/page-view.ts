// The title and emoji are resolved on each build and never stored so a rename shows at once.

import type { Node as PMNode } from 'prosemirror-model';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { getIconMarkup } from '@/components/icon/icon-registry';
import { navigate } from '@/app/router';
import { openNoteInPeek } from '@/peek/store';
import { editorText } from '../editor-text';

const ROOT = 'notes-page-row';

function referenceOf(node: PMNode): string {
  return String(node.attrs.referenceNoteId ?? '');
}

function drawNeutralMark(mark: HTMLSpanElement, database = false): void {
  mark.removeAttribute('data-emoji');
  mark.innerHTML = getIconMarkup(database ? 'notes/database' : 'notes/page') ?? '';
}

export function pageBlockView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { view, services } = args;

  const dom = document.createElement('a');
  dom.className = ROOT;
  // Without this the caret can enter the row. The row has no position to map back to.
  dom.setAttribute('contenteditable', 'false');

  const mark = document.createElement('span');
  mark.className = `${ROOT}-mark`;
  const title = document.createElement('span');
  title.className = `${ROOT}-title`;

  dom.append(mark, title);

  /** Uses the live position because the node captured at build goes stale. */
  function nodeAtPos(): PMNode | null {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    return node && node.type === args.node.type ? node : null;
  }

  function draw(node: PMNode): void {
    const reference = referenceOf(node);
    const resolved = reference.length > 0 ? services.resolveNoteTitle(reference) : undefined;
    // A supplier that cannot report loading is treated as loaded.
    const known = services.notes?.isLoaded() ?? true;
    const missing = reference.length === 0 || (known && resolved === undefined);

    if (missing) {
      dom.setAttribute('data-page-state', 'missing');
      dom.removeAttribute('href');
      title.textContent = editorText('PageMissingTitle');
      drawNeutralMark(mark);
      return;
    }

    dom.setAttribute('href', `#/notes/${reference}`);

    if (resolved === undefined) {
      dom.setAttribute('data-page-state', 'resolving');
      // Left blank on purpose since a placeholder bar is drawn instead.
      title.textContent = '';
      drawNeutralMark(mark);
      return;
    }

    dom.setAttribute('data-page-state', 'ready');
    // An untitled note is resolved and not missing. The two read differently.
    title.textContent = resolved.trim() || editorText('PageUntitled');

    const emoji = services.resolveNoteEmoji?.(reference)?.trim();
    if (emoji) {
      mark.setAttribute('data-emoji', '');
      mark.textContent = emoji;
    } else {
      drawNeutralMark(mark, services.isDatabasePage?.(reference));
    }
  }

  draw(args.node);

  function open(event: Event): void {
    const node = nodeAtPos() ?? args.node;
    const reference = referenceOf(node);
    if (reference.length === 0 || dom.getAttribute('data-page-state') === 'missing') return;
    // The browser does not follow links inside contenteditable so the route is set here.
    // The href stays for focus and link semantics.
    event.preventDefault();
    if (event instanceof MouseEvent && event.altKey) openNoteInPeek(reference);
    else navigate('notes', reference);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (event.target !== dom) return;
    open(event);
  }

  const warm = services.notes?.warmOnHover?.(() => {
    const reference = referenceOf(nodeAtPos() ?? args.node);
    return reference.length > 0 && dom.getAttribute('data-page-state') !== 'missing' ? reference : null;
  });
  function onPointerDown(event: PointerEvent): void {
    if (event.button === 0) warm?.press();
  }

  dom.addEventListener('click', open);
  dom.addEventListener('keydown', onKeyDown);
  if (warm) {
    dom.addEventListener('pointerenter', warm.enter);
    dom.addEventListener('pointerleave', warm.leave);
    dom.addEventListener('pointerdown', onPointerDown);
  }

  // Redraws on library load so a row does not report a note as deleted while loading.
  const unsubscribe = services.notes?.subscribe(() => {
    draw(nodeAtPos() ?? args.node);
  });

  return {
    dom,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      draw(node);
      return true;
    },
    ignoreMutation(mutation) {
      return mutation.type !== 'selection';
    },
    destroy() {
      dom.removeEventListener('click', open);
      dom.removeEventListener('keydown', onKeyDown);
      if (warm) {
        dom.removeEventListener('pointerenter', warm.enter);
        dom.removeEventListener('pointerleave', warm.leave);
        dom.removeEventListener('pointerdown', onPointerDown);
        warm.dispose();
      }
      unsubscribe?.();
    },
  };
}
