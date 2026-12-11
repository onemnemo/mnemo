// The `<pre>` holds the codeLine so caret, undo and clipboard work as in a paragraph.

import type { Node as PMNode } from 'prosemirror-model';
import { createElement } from 'react';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { asOwnUndoStep } from '../history';
import { lineText } from '../blocks/shared';
import { mountPortalNodeView, type PortalNodeView } from '../view/portal-registry';
import { CodeChrome } from './CodeChrome';
import { codeLanguageLabel } from './languages';
import { editorText } from '../editor-text';
import { blockLocal } from '../windowing/view-state';

const ROOT = 'notes-code';

export const CODE_FOLD_AT = 24;

function lineCount(node: PMNode): number {
  const text = lineText(node);
  return text.length === 0 ? 1 : text.split('\n').length;
}

export function codeBlockView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { view, services } = args;

  const dom = document.createElement('div');
  dom.className = ROOT;

  const frame = document.createElement('div');
  frame.className = `${ROOT}-frame`;
  dom.appendChild(frame);

  const scroll = document.createElement('div');
  scroll.className = `${ROOT}-scroll scroll-thin`;
  frame.appendChild(scroll);

  const gutter = document.createElement('div');
  gutter.className = `${ROOT}-gutter`;
  gutter.setAttribute('aria-hidden', 'true');
  gutter.setAttribute('contenteditable', 'false');

  const source = document.createElement('pre');
  source.className = `${ROOT}-source`;
  scroll.appendChild(source);

  const fold = document.createElement('button');
  fold.type = 'button';
  fold.tabIndex = -1;
  fold.className = `${ROOT}-fold`;
  fold.setAttribute('contenteditable', 'false');
  const foldLabel = document.createElement('span');
  foldLabel.className = `${ROOT}-fold-label`;
  foldLabel.innerHTML =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const foldText = document.createTextNode('');
  foldLabel.appendChild(foldText);
  fold.appendChild(foldLabel);

  const less = document.createElement('button');
  less.type = 'button';
  less.tabIndex = -1;
  less.className = `${ROOT}-less`;
  less.setAttribute('contenteditable', 'false');
  less.textContent = editorText('CodeShowLess');

  const staticHeader = document.createElement('div');
  staticHeader.className = `${ROOT}-static-header`;
  staticHeader.setAttribute('contenteditable', 'false');

  const captionRow = document.createElement('div');
  captionRow.className = `${ROOT}-caption`;
  captionRow.setAttribute('contenteditable', 'false');
  const captionField = document.createElement('input');
  captionField.type = 'text';
  captionField.placeholder = editorText('CodeCaptionPlaceholder');
  captionField.setAttribute('aria-label', editorText('CodeCaption'));
  captionRow.appendChild(captionField);

  let currentNode = args.node;
  /**
   * View state because how much of a long block shows is not note data. Kept by block so a rebuilt view shows the
   * same.
   */
  const local = blockLocal(view, String(args.node.attrs.sid ?? ''), 'code', () => ({
    expanded: false,
    /** A caption with text always shows and an empty field is removed on blur. */
    captionOpen: String(args.node.attrs.caption ?? '').length > 0,
  }));
  let chrome: PortalNodeView | null = null;
  /** Lines the gutter is drawn for so typing does not rebuild it. */
  let gutterLines = -1;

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
      asOwnUndoStep(
        view.state.tr.setNodeMarkup(live.pos, undefined, { ...live.node.attrs, ...patch }),
      ),
    );
  }

  function commitCaption(): void {
    const live = liveNode();
    if (!live) return;
    if (String(live.node.attrs.caption ?? '') === captionField.value) return;
    // Not its own undo step so typing groups into one undo.
    view.dispatch(
      view.state.tr.setNodeMarkup(live.pos, undefined, {
        ...live.node.attrs,
        caption: captionField.value,
      }),
    );
  }

  captionField.addEventListener('input', commitCaption);
  captionField.addEventListener('blur', () => {
    if (captionField.value.trim().length > 0 || !local.captionOpen) return;
    local.captionOpen = false;
    // Uses the live node since the stale node may still hold the old caption.
    render(liveNode()?.node ?? currentNode);
  });
  captionField.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    captionField.blur();
    view.focus();
  });

  fold.addEventListener('mousedown', (event) => event.preventDefault());
  fold.addEventListener('click', () => {
    local.expanded = true;
    render(currentNode);
  });
  less.addEventListener('mousedown', (event) => event.preventDefault());
  less.addEventListener('click', () => {
    local.expanded = false;
    render(currentNode);
  });

  async function copySource(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(lineText(currentNode));
      return true;
    } catch {
      return false;
    }
  }

  function toggleCaption(): void {
    local.captionOpen = !local.captionOpen;
    if (!local.captionOpen && captionField.value.length > 0) commitAttrs({ caption: '' });
    render(currentNode);
    if (local.captionOpen) requestAnimationFrame(() => captionField.focus());
  }

  function renderChrome(node: PMNode): void {
    if (!view.editable || !services.portals) {
      staticHeader.textContent = codeLanguageLabel(String(node.attrs.language ?? ''));
      if (staticHeader.parentNode !== frame) frame.insertBefore(staticHeader, scroll);
      return;
    }
    const element = createElement(CodeChrome, {
      language: String(node.attrs.language ?? ''),
      wrap: node.attrs.wrap === true,
      numbers: node.attrs.numbers === true,
      caption: local.captionOpen,
      onLanguage: (value: string) => commitAttrs({ language: value }),
      onWrap: () => commitAttrs({ wrap: !(currentNode.attrs.wrap === true) }),
      onNumbers: () => commitAttrs({ numbers: !(currentNode.attrs.numbers === true) }),
      onCaption: toggleCaption,
      onCopy: copySource,
    });
    if (chrome) {
      chrome.update(element);
      return;
    }
    chrome = mountPortalNodeView(services.portals, element, {
      className: `${ROOT}-chrome-mount`,
      near: dom,
    });
    frame.insertBefore(chrome.dom, scroll);
  }

  function renderGutter(node: PMNode): void {
    const wanted = node.attrs.numbers === true;
    if (!wanted) {
      gutter.remove();
      gutterLines = -1;
      return;
    }
    if (gutter.parentNode !== scroll) scroll.insertBefore(gutter, source);
    const lines = lineCount(node);
    if (lines === gutterLines) return;
    gutterLines = lines;
    gutter.style.minWidth = `${String(lines).length + 1}ch`;
    const rows = document.createDocumentFragment();
    for (let i = 1; i <= lines; i++) {
      const row = document.createElement('div');
      row.textContent = String(i);
      rows.appendChild(row);
    }
    gutter.replaceChildren(rows);
  }

  function render(node: PMNode): void {
    currentNode = node;
    dom.setAttribute('data-language', String(node.attrs.language ?? ''));
    dom.toggleAttribute('data-wrap', node.attrs.wrap === true);

    const lines = lineCount(node);
    const folded = lines > CODE_FOLD_AT && !local.expanded;
    frame.toggleAttribute('data-folded', folded);
    if (folded) {
      foldText.data = editorText('CodeShowAll', { 0: lines });
      if (fold.parentNode !== frame) frame.appendChild(fold);
    } else {
      fold.remove();
    }
    if (local.expanded && lines > CODE_FOLD_AT) {
      if (less.parentNode !== dom) frame.after(less);
    } else {
      less.remove();
    }

    renderGutter(node);

    const caption = String(node.attrs.caption ?? '');
    if (caption.length > 0) local.captionOpen = true;
    if (local.captionOpen) {
      // Written only when it differs since a write resets the caret while typing.
      if (captionField.value !== caption && document.activeElement !== captionField) {
        captionField.value = caption;
      }
      if (captionRow.parentNode !== dom) dom.appendChild(captionRow);
      captionField.readOnly = !view.editable;
    } else {
      captionRow.remove();
    }

    renderChrome(node);
  }

  render(args.node);

  return {
    dom,
    contentDOM: source,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      render(node);
      return true;
    },
    ignoreMutation(mutation) {
      if (mutation.type === 'selection') return false;
      if (source.contains(mutation.target)) return false;
      return true;
    },
    stopEvent(event) {
      return event.target instanceof Node && captionRow.contains(event.target);
    },
    destroy(): void {
      chrome?.destroy();
      chrome = null;
    },
  };
}
