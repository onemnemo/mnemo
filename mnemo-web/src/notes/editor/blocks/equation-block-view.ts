import type { Node as PMNode } from 'prosemirror-model';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { asOwnUndoStep } from '../history';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import { fallbackClass, renderMath } from '../atoms/katex';
import { mountEquationEditor, type EquationEditorHandle } from '../atoms/equation-editor';
import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';
import { editorText } from '../editor-text';
import { blockPin } from '../windowing/view-state';

const ROOT = 'notes-equation-block';

function doneLabel(): string {
  return `${createTranslate(useI18nStore.getState().bundle)('Common', 'Done')} ↵`;
}

function latexOf(node: PMNode): string {
  return String(node.attrs.latex ?? '');
}

export function equationBlockView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { view } = args;
  const dom = document.createElement('div');
  dom.className = ROOT;
  // Keeps the caret out of KaTeX output which has no position to map back to.
  dom.setAttribute('contenteditable', 'false');
  // A read-only mount has nothing to activate so it is not a tab stop.
  if (view.editable) dom.tabIndex = 0;

  let rendered: string | null = null;
  let editor: EquationEditorHandle | null = null;
  let focusScope: TransientFocusScope | null = null;
  let sid = String(args.node.attrs.sid ?? '');
  const pin = blockPin(view, 'equation');

  // The open flyout and its live preview live in this view, so the block stays live while it is open.
  function syncPin(): void {
    pin.sync(sid, editor !== null);
  }

  function clearEditor(): void {
    editor = null;
    syncPin();
  }

  function draw(latex: string): void {
    rendered = latex;
    if (latex.length === 0) {
      dom.classList.add(`${ROOT}-empty`);
      dom.classList.remove(fallbackClass);
      dom.removeAttribute('role');
      dom.textContent = editorText('EquationPlaceholder');
      dom.setAttribute('aria-label', editorText('Equation'));
      return;
    }
    dom.classList.remove(`${ROOT}-empty`);
    renderMath(dom, latex, latex, { display: true });
  }

  draw(latexOf(args.node));

  function nodeAtPos(): PMNode | null {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    return node && node.type === args.node.type ? node : null;
  }

  function commit(latex: string): void {
    const pos = args.getPos();
    if (pos === undefined) return;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node.type !== args.node.type) return;
    // Undo restores only this source change and not earlier edits.
    view.dispatch(asOwnUndoStep(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex })));
  }

  function closeEditor(): void {
    editor?.destroy();
    clearEditor();
  }

  function openEditor(): void {
    // Read-only mounts must not offer an edit the autosave cannot persist.
    if (!view.editable || editor) return;
    const node = nodeAtPos();
    if (!node) return;

    // Captured before the editor takes focus so cancel can restore the selection.
    focusScope = openTransientFocus(view);

    const original = latexOf(node);
    editor = mountEquationEditor({
      initialLatex: original,
      anchor: dom,
      placeholder: editorText('EquationFlyoutPlaceholder'),
      doneLabel: doneLabel(),
      onChange(latex) {
        draw(latex);
      },
      onCommit(latex) {
        clearEditor();
        commit(latex);
        focusScope?.release();
        focusScope = null;
        view.focus();
      },
      onCancel() {
        clearEditor();
        draw(latexOf(nodeAtPos() ?? args.node));
        focusScope?.restore();
        focusScope = null;
      },
      onArrowEscape(_direction, latex) {
        clearEditor();
        commit(latex);
        focusScope?.release();
        focusScope = null;
        view.focus();
      },
    });
    syncPin();
    editor.focus();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Ignores keys that bubble out of the open editor.
    if (event.target !== dom) return;
    event.preventDefault();
    openEditor();
  }

  dom.addEventListener('click', openEditor);
  dom.addEventListener('keydown', onKeyDown);

  return {
    dom,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      sid = String(node.attrs.sid ?? '');
      syncPin();
      const latex = latexOf(node);
      // Unchanged source is not redrawn because a rebuild on every transaction is wasteful.
      if (latex !== rendered) draw(latex);
      return true;
    },
    // No contentDOM since the live preview redraws the KaTeX outside a transaction.
    ignoreMutation(mutation) {
      return mutation.type !== 'selection';
    },
    destroy() {
      dom.removeEventListener('click', openEditor);
      dom.removeEventListener('keydown', onKeyDown);
      closeEditor();
      focusScope = null;
      pin.release();
    },
  };
}
