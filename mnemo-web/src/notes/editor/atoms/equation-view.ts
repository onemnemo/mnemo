// A blank source draws a placeholder since KaTeX typesets it to zero pixels.

import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import { asOwnUndoStep } from '../history';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';
import { fallbackClass, renderMath } from './katex';
import { mountEquationEditor, type ArrowEscape, type EquationEditorHandle } from './equation-editor';
import { consumeOpenOnInsert, opensEditorAt } from './open-on-insert';
import { editorText } from '../editor-text';

const ROOT = 'notes-equation';

function latexOf(node: PMNode): string {
  return String(node.attrs.latex ?? '');
}

function isBlank(latex: string): boolean {
  return latex.trim().length === 0;
}

function doneLabel(): string {
  return `${createTranslate(useI18nStore.getState().bundle)('Common', 'Done')} ↵`;
}

export function equationView(args: RealizedBlockViewArgs<Record<string, unknown>>): RealizedBlockView {
  const view = args.view;
  const dom = document.createElement('span');
  dom.className = `notes-atom ${ROOT}`;
  // Set as an attribute since ProseMirror reads that rather than the IDL property.
  dom.setAttribute('contenteditable', 'false');

  let rendered: string | null = null;
  let editor: EquationEditorHandle | null = null;
  let focusScope: TransientFocusScope | null = null;
  let destroyed = false;

  function draw(latex: string): void {
    rendered = latex;
    if (isBlank(latex)) {
      dom.classList.add(`${ROOT}-empty`);
      dom.classList.remove(fallbackClass);
      // The chip is a control rather than maths so a screen reader does not announce a formula.
      dom.removeAttribute('role');
      dom.textContent = editorText('Equation');
      dom.title = editorText('EquationPlaceholder');
      dom.setAttribute('aria-label', editorText('EquationPlaceholder'));
      return;
    }
    dom.classList.remove(`${ROOT}-empty`);
    dom.removeAttribute('title');
    renderMath(dom, latex, latex);
  }

  draw(latexOf(args.node));

  function nodeAtPos(): PMNode | null {
    const pos = args.getPos();
    if (pos === undefined) return null;
    const node = view.state.doc.nodeAt(pos);
    return node && node.type === args.node.type ? node : null;
  }

  function remove(): void {
    const pos = args.getPos();
    if (pos === undefined) return;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node.type !== args.node.type) return;
    const tr = view.state.tr.delete(pos, pos + node.nodeSize);
    view.dispatch(asOwnUndoStep(tr.setSelection(TextSelection.create(tr.doc, pos))));
  }

  function commit(latex: string, escape?: ArrowEscape): void {
    // A blank source removes the atom since it could not be seen or reopened.
    if (isBlank(latex)) {
      remove();
      return;
    }

    const pos = args.getPos();
    if (pos === undefined) return;
    const node = view.state.doc.nodeAt(pos);
    if (!node || node.type !== args.node.type) return;

    let tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex });
    if (escape) {
      const caret = escape === 'before' ? pos : pos + 1;
      tr = tr.setSelection(TextSelection.create(tr.doc, caret));
    }
    view.dispatch(asOwnUndoStep(tr));
  }

  function refocus(): void {
    (view as EditorView).focus();
  }

  function openEditor(): void {
    // Read-only views must not offer edits they cannot save.
    if (!view.editable || editor) return;
    const node = nodeAtPos();
    if (!node) return;

    // Captured before the popover takes focus so cancel can restore the selection.
    focusScope = openTransientFocus(view);

    editor = mountEquationEditor({
      initialLatex: latexOf(node),
      anchor: dom,
      placeholder: editorText('EquationFlyoutPlaceholder'),
      doneLabel: doneLabel(),
      onChange(latex) {
        draw(latex);
      },
      onCommit(latex) {
        editor = null;
        commit(latex);
        focusScope?.release();
        focusScope = null;
        refocus();
      },
      onCancel() {
        editor = null;
        const kept = latexOf(nodeAtPos() ?? args.node);
        if (isBlank(kept)) {
          focusScope?.release();
          focusScope = null;
          remove();
          refocus();
          return;
        }
        draw(kept);
        focusScope?.restore();
        focusScope = null;
      },
      onArrowEscape(direction, latex) {
        editor = null;
        commit(latex, direction);
        focusScope?.release();
        focusScope = null;
        refocus();
      },
    });
    editor.focus();
  }

  dom.addEventListener('click', openEditor);

  const insertedAt = args.getPos();
  if (insertedAt !== undefined && opensEditorAt(view.state, insertedAt)) {
    // Deferred by a microtask because the view is still applying the transaction that built it.
    queueMicrotask(() => {
      if (destroyed) return;
      // Answered so a view rebuilt for this atom does not open it again.
      if (opensEditorAt(view.state, insertedAt)) view.dispatch(consumeOpenOnInsert(view.state.tr));
      openEditor();
    });
  }

  return {
    dom,
    update(node: PMNode): boolean {
      if (node.type !== args.node.type) return false;
      const latex = latexOf(node);
      if (latex !== rendered) draw(latex);
      return true;
    },
    // The live preview redraws KaTeX output outside a transaction so DOM mutations are ignored.
    ignoreMutation(mutation) {
      return mutation.type !== 'selection';
    },
    destroy() {
      destroyed = true;
      dom.removeEventListener('click', openEditor);
      editor?.destroy();
      editor = null;
      focusScope = null;
    },
  };
}
