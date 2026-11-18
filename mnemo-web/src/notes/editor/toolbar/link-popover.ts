/**
 * The link address field: sets, retargets or removes a link.
 *
 * Not a dialog. Opened from the formatting toolbar's Link button it draws over the toolbar, in the
 * toolbar's own place and tone, so the row turns into an address field. Opened from the
 * `editor.link` chord or the link card's Edit action it hangs under the caret or the link. Either
 * way it is a body-level, viewport-positioned bar mounted outside ProseMirror's content, so its own
 * DOM is never read as document corruption.
 *
 * One field per formatting-toolbar view, opened from three places that must never disagree about
 * what "edit the link" does: the toolbar button, the chord (the only route to a link with a
 * collapsed caret, since the toolbar hides for an empty selection) and the link card.
 *
 * Enter applies. An address that cannot be a link keeps the field open with a red hairline and one
 * line under it. Escape closes it and hands the caret back.
 */

import type { EditorView } from 'prosemirror-view';
import { openExternally } from '@/lib/external';
import { getIconMarkup } from '../../../components/icon/icon-registry';
import { useI18nStore } from '../../../i18n/store';
import { createTranslate } from '../../../i18n/translate';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import type { Rect } from '../floating/position';
import { canOpenExternally } from '../marks/link-chip';
import { applyLink, currentLinkContext, isLinkableAddress, removeLink } from '../marks/link-commands';

const ROOT = 'notes-link-flyout';

/** Reads the active bundle at call time, so it follows a language change. */
function translate(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)('NotesEditor', key);
}

/**
 * Over the anchor and centred on it when the field replaces the toolbar, otherwise below the anchor
 * and left-aligned to it, flipped above when there is no room below. Always clamped into the viewport.
 */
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
  // Never let ProseMirror treat this card's own DOM as document content.
  dom.setAttribute('contenteditable', 'false');
  dom.setAttribute('role', 'dialog');
  dom.setAttribute('aria-label', translate(context.hasLink ? 'EditLinkTitle' : 'InsertLinkTitle'));
  // A press on the bar's own chrome must not take the caret out of the text.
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
  urlInput.placeholder = translate('LinkFieldPlaceholder');
  urlInput.setAttribute('aria-label', translate('InsertLinkUrlLabel'));
  urlInput.spellcheck = false;
  urlInput.autocomplete = 'off';
  urlInput.inputMode = 'url';
  bar.append(lead, urlInput);

  let remove: HTMLButtonElement | null = null;
  if (context.hasLink) {
    if (canOpenExternally(context.href)) {
      const open = iconButton('common/globe', translate('LinkOpen'), `${ROOT}-open`);
      open.addEventListener('click', () => {
        openExternally(context.href);
      });
      bar.appendChild(open);
    }
    remove = iconButton('formatting-toolbar/unlink', translate('InsertLinkRemoveLink'), `${ROOT}-remove`);
    bar.appendChild(remove);
    const divider = document.createElement('span');
    divider.className = `${ROOT}-divider`;
    bar.appendChild(divider);
  }

  const done = document.createElement('button');
  done.type = 'button';
  done.className = `${ROOT}-done`;
  done.textContent = translate(context.hasLink ? 'LinkFieldSave' : 'LinkFieldAdd');
  const enter = document.createElement('span');
  enter.className = `${ROOT}-enter`;
  enter.textContent = '↵';
  done.appendChild(enter);
  bar.appendChild(done);

  const error = document.createElement('p');
  error.className = `${ROOT}-error`;
  error.setAttribute('role', 'alert');
  error.textContent = translate('LinkNotAnAddress');
  error.hidden = true;

  dom.append(bar, error);
  document.body.appendChild(dom);

  return { dom, bar, urlInput, done, remove, error };
}

export interface LinkOpenOptions {
  /** Seeds the field with this address instead of the one under the selection. */
  readonly href?: string;
  /** Draws over the anchor, centred on it, instead of below it. */
  readonly inPlace?: boolean;
}

export interface LinkPopoverHandle {
  isOpen(): boolean;
  /** Whether `node` is part of the open field, so a document-level click handler can ignore it. */
  contains(node: Node): boolean;
  /**
   * Opens for `anchor` if nothing is open; a no-op while already open, so a
   * repeated chord cannot cancel an edit in progress. Returns whether it
   * opened, the shortcut's own "did this do anything" answer.
   */
  open(anchor: Rect, options?: LinkOpenOptions): boolean;
  /** Opens if closed, cancels and closes (refocusing the editor) if open: the toolbar button's click. */
  toggle(anchor: Rect, options?: LinkOpenOptions): void;
  /**
   * Dismisses without forcing focus, for the toolbar's own outside-press
   * handling and for whenever it hides itself; a no-op while already closed.
   */
  close(): void;
  destroy(): void;
}

export interface LinkPopoverHooks {
  /** Called whenever the field goes away, however it went. */
  readonly onClose?: () => void;
}

/**
 * One field per formatting-toolbar view. Reads `view.state` fresh at every
 * open rather than once at construction, so the href it seeds with and the
 * selection it applies to are always the live ones, the discipline the
 * equation NodeView's own popover follows.
 */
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

  /**
   * Tears the card down, resolves the focus scope, and returns the caret to
   * the document. The path every resolution the popover itself drives ends
   * on: Escape, Enter, Done, Remove, and toggling the trigger button closed
   * again. All of those are the user finishing with the popover, the same
   * moment Escape resolves the equation flyout by refocusing the editor.
   */
  function settle(outcome: 'commit' | 'cancel'): void {
    const scope = focusScope;
    focusScope = null;
    teardown();
    if (outcome === 'commit') scope?.release();
    else scope?.restore();
    view.focus();
  }

  /**
   * Tears the card down and stands the focus scope down, but does not touch
   * DOM focus or the selection. For the one resolution that is not the user
   * finishing with the popover: a press elsewhere on the page, already
   * claiming focus for itself. `restore()` is not what this wants either,
   * its whole contract ends in an unconditional `view.focus()`, exactly the
   * theft this is trying to avoid. `release()` is the same call the
   * toolbar's own outside-press branch makes on its focus scope, for the
   * same reason: the popover never touched `state.selection` while it was
   * open, so there is nothing to put back, only a scope to stop holding.
   */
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
      // An emptied field on confirm removes an existing link, matching the
      // desktop; with nothing to remove it is the same as cancelling.
      if (card.remove) settle(removeLink()(view.state, view.dispatch) ? 'commit' : 'cancel');
      else settle('cancel');
      return;
    }
    // Left open when the text is not an address or the schema would refuse it, since committing
    // would silently drop it. `isSafeUrl` is the same gate the mark's own `getAttrs`/`toDOM` enforce.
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
    // The Enter that confirms an input method's candidate is not a request to apply.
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

    // Captured before this takes DOM focus, so Escape or an outside press can
    // put the selection back even if something else moved it while open.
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
    // The view is going away with it; there is nothing left to restore into.
    focusScope = null;
  }

  return { isOpen, contains, open, toggle, close: dismiss, destroy };
}
