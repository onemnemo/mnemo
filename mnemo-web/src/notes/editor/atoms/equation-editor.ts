// The card lives on document.body since foreign DOM inside the editor is stripped on redraw.

export type ArrowEscape = 'before' | 'after';

export interface EquationEditorOptions {
  readonly initialLatex: string;
  readonly anchor?: HTMLElement;
  readonly placeholder?: string;
  readonly doneLabel?: string;
  onChange?(latex: string): void;
  onCommit(latex: string): void;
  onCancel(): void;
  onArrowEscape(direction: ArrowEscape, latex: string): void;
}

export interface EquationEditorHandle {
  readonly dom: HTMLElement;
  readonly input: HTMLInputElement;
  focus(): void;
  destroy(): void;
}

function placeAt(dom: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const width = dom.offsetWidth;
  const height = dom.offsetHeight;
  dom.style.left = `${String(Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)))}px`;
  let top = rect.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
  dom.style.top = `${String(top)}px`;
}

export function mountEquationEditor(options: EquationEditorOptions): EquationEditorHandle {
  const dom = document.createElement('div');
  dom.className = 'notes-equation-flyout';
  dom.setAttribute('contenteditable', 'false');

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'notes-equation-editor-source';
  input.value = options.initialLatex;
  if (options.placeholder) input.placeholder = options.placeholder;
  input.spellcheck = false;
  input.autocomplete = 'off';

  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'notes-equation-flyout-done';
  done.textContent = options.doneLabel ?? '↵';

  dom.append(input, done);

  let closed = false;

  function close(): void {
    if (closed) return;
    closed = true;
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKeydown);
    done.removeEventListener('click', onDone);
    document.removeEventListener('pointerdown', onOutside, true);
    dom.remove();
  }

  function onInput(): void {
    options.onChange?.(input.value);
  }

  function commitNow(): void {
    const latex = input.value;
    close();
    options.onCommit(latex);
  }

  function onDone(): void {
    if (closed) return;
    commitNow();
  }

  // It commits rather than cancels since every keystroke is already written through.
  function onOutside(event: PointerEvent): void {
    if (closed) return;
    if (event.target instanceof Node && dom.contains(event.target)) return;
    commitNow();
  }

  function atStart(): boolean {
    return input.selectionStart === 0 && input.selectionEnd === 0;
  }

  function atEnd(): boolean {
    const end = input.value.length;
    return input.selectionStart === end && input.selectionEnd === end;
  }

  function onKeydown(event: KeyboardEvent): void {
    if (closed) return;

    switch (event.key) {
      case 'Enter': {
        event.preventDefault();
        commitNow();
        return;
      }
      case 'Escape': {
        event.preventDefault();
        close();
        options.onCancel();
        return;
      }
      case 'ArrowLeft': {
        if (!atStart()) return;
        event.preventDefault();
        const latex = input.value;
        close();
        options.onArrowEscape('before', latex);
        return;
      }
      case 'ArrowRight': {
        if (!atEnd()) return;
        event.preventDefault();
        const latex = input.value;
        close();
        options.onArrowEscape('after', latex);
        return;
      }
      default:
        return;
    }
  }

  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKeydown);
  done.addEventListener('click', onDone);
  // Capture phase so the card resolves even when another handler swallows the click.
  document.addEventListener('pointerdown', onOutside, true);

  document.body.appendChild(dom);
  if (options.anchor) placeAt(dom, options.anchor);

  return {
    dom,
    input,
    focus() {
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
    },
    destroy: close,
  };
}
