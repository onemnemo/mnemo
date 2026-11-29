import type { EditorView } from 'prosemirror-view';
import { openExternally } from '@/lib/external';
import { getIconMarkup } from '@/components/icon/icon-registry';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import type { Rect } from '../floating/position';
import { canOpenExternally } from '../marks/link-chip';
import { applyLink, currentLinkContext, isLinkableAddress, removeLink } from '../marks/link-commands';
import { editorText } from '../editor-text';

const ROOT = 'notes-link-flyout';

function placeAt(dom: HTMLElement, anchor: Rect, inPlace: boolean): void {
  const width = dom.offsetWidth;
  const height = dom.offsetHeight;
  const wanted = inPlace ? (anchor.left + anchor.right) / 2 - width / 2 : anchor.left;
  const left = Math.max(8, Math.min(wanted, window.innerWidth - width - 8));
  dom.style.left = `${String(left)}px`;
  let top = inPlace ? anchor.top : anchor.bottom + 6;
  if (top + height > window.innerHeight - 8) top = Math.max(8, anchor.top - height - 6);
  dom.style.top = `${String(top)}px`;
}

interface Card {
  readonly dom: HTMLElement;
  readonly bar: HTMLElement;
  readonly urlInput: HTMLInputElement;
  readonly done: HTMLButtonElement;
  readonly remove: HTMLButtonElement | null;
  readonly error: HTMLElement;
}

function iconButton(icon: string, label: string, className: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${ROOT}-icon-button ${className}`;
  button.title = label;
  button.setAttribute('aria-label', label);
  const markup = getIconMarkup(icon);
  if (markup) button.innerHTML = markup;
  return button;
}

function buildCard(context: NonNullable<ReturnType<typeof currentLinkContext>>): Card {
  const dom = document.createElement('div');
  dom.className = `${ROOT} animate-menu-in`;
  dom.setAttribute('contenteditable', 'false');
  dom.setAttribute('role', 'dialog');
  dom.setAttribute('aria-label', editorText(context.hasLink ? 'EditLinkTitle' : 'InsertLinkTitle'));
  dom.addEventListener('mousedown', (event) => {
    if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
  });

  const bar = document.createElement('div');
  bar.className = `${ROOT}-bar`;

  const lead = document.createElement('span');
  lead.className = `${ROOT}-lead`;
  const leadIcon = getIconMarkup('formatting-toolbar/link');
  if (leadIcon) lead.innerHTML = leadIcon;

  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.className = `${ROOT}-input`;
  urlInput.value = context.href;
  urlInput.placeholder = editorText('LinkFieldPlaceholder');
  urlInput.setAttribute('aria-label', editorText('InsertLinkUrlLabel'));
  urlInput.spellcheck = false;
  urlInput.autocomplete = 'off';
  urlInput.inputMode = 'url';
  bar.append(lead, urlInput);

  let remove: HTMLButtonElement | null = null;
  if (context.hasLink) {
    if (canOpenExternally(context.href)) {
      const open = iconButton('common/globe', editorText('LinkOpen'), `${ROOT}-open`);
      open.addEventListener('click', () => {
        openExternally(context.href);
      });
      bar.appendChild(open);
    }
    remove = iconButton('formatting-toolbar/unlink', editorText('InsertLinkRemoveLink'), `${ROOT}-remove`);
    bar.appendChild(remove);
    const divider = document.createElement('span');
    divider.className = `${ROOT}-divider`;
    bar.appendChild(divider);
  }

  const done = document.createElement('button');
  done.type = 'button';
  done.className = `${ROOT}-done`;
  done.textContent = editorText(context.hasLink ? 'LinkFieldSave' : 'LinkFieldAdd');
  const enter = document.createElement('span');
  enter.className = `${ROOT}-enter`;
  enter.textContent = '↵';
  done.appendChild(enter);
  bar.appendChild(done);

  const error = document.createElement('p');
  error.className = `${ROOT}-error`;
  error.setAttribute('role', 'alert');
  error.textContent = editorText('LinkNotAnAddress');
  error.hidden = true;

  dom.append(bar, error);
  document.body.appendChild(dom);

  return { dom, bar, urlInput, done, remove, error };
}

export interface LinkOpenOptions {
  readonly href?: string;
  readonly inPlace?: boolean;
}

export interface LinkPopoverHandle {
  isOpen(): boolean;
  contains(node: Node): boolean;
  open(anchor: Rect, options?: LinkOpenOptions): boolean;
  toggle(anchor: Rect, options?: LinkOpenOptions): void;
  close(): void;
  destroy(): void;
}

export interface LinkPopoverHooks {
  readonly onClose?: () => void;
}

export function createLinkPopover(view: EditorView, hooks: LinkPopoverHooks = {}): LinkPopoverHandle {
  let card: Card | null = null;
  let focusScope: TransientFocusScope | null = null;

  function isOpen(): boolean {
    return card !== null;
  }

  function contains(node: Node): boolean {
    return card?.dom.contains(node) ?? false;
  }

  function showError(): void {
    if (!card) return;
    card.error.hidden = false;
    card.bar.classList.add('is-invalid');
    card.urlInput.setAttribute('aria-invalid', 'true');
  }

  function teardown(): void {
    if (!card) return;
    card.dom.remove();
    card = null;
    hooks.onClose?.();
  }

  function settle(outcome: 'commit' | 'cancel'): void {
    const scope = focusScope;
    focusScope = null;
    teardown();
    if (outcome === 'commit') scope?.release();
    else scope?.restore();
    view.focus();
  }

  function dismiss(): void {
    if (!card) return;
    const scope = focusScope;
    focusScope = null;
    teardown();
    scope?.release();
  }

  function commitApply(): void {
    if (!card) return;
    const href = card.urlInput.value.trim();
    if (href.length === 0) {
      if (card.remove) settle(removeLink()(view.state, view.dispatch) ? 'commit' : 'cancel');
      else settle('cancel');
      return;
    }
    // Stays open for text that is not an address since committing would drop it silently.
    if (!isLinkableAddress(href) || !applyLink(href)(view.state, view.dispatch)) {
      showError();
      return;
    }
    settle('commit');
  }

  function commitRemove(): void {
    if (!card) return;
    settle(removeLink()(view.state, view.dispatch) ? 'commit' : 'cancel');
  }

  function cancel(): void {
    if (card) settle('cancel');
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      commitApply();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      cancel();
    }
  }

  function open(anchor: Rect, options: LinkOpenOptions = {}): boolean {
    if (card) return false;
    const { href, inPlace = false } = options;
    const liveContext = currentLinkContext(view.state);
    if (!liveContext) return false;
    const context = href === undefined
      ? liveContext
      : { ...liveContext, href, hasLink: true };

    // Captured before focus moves so Escape can restore the selection.
    focusScope = openTransientFocus(view);
    const built = buildCard(context);
    card = built;
    placeAt(built.dom, anchor, inPlace);

    built.urlInput.addEventListener('keydown', onKeydown);
    built.urlInput.addEventListener('input', () => {
      built.error.hidden = true;
      built.bar.classList.remove('is-invalid');
      built.urlInput.removeAttribute('aria-invalid');
    });
    built.done.addEventListener('click', commitApply);
    built.remove?.addEventListener('click', commitRemove);

    built.urlInput.focus();
    built.urlInput.select();
    return true;
  }

  function toggle(anchor: Rect, options?: LinkOpenOptions): void {
    if (card) cancel();
    else open(anchor, options);
  }

  function destroy(): void {
    teardown();
    focusScope = null;
  }

  return { isOpen, contains, open, toggle, close: dismiss, destroy };
}
