import { getIconMarkup } from '@/components/icon/icon-registry';
import { useI18nStore } from '@/i18n/store';
import { createTranslate } from '@/i18n/translate';
import { noteIdOfHref } from '@/peek/read-only-links';
import { placeCard, type Rect } from '../floating/position';
import { editorText } from '../editor-text';

const ROOT = 'notes-link-chip';

function peekLabel(): string {
  return createTranslate(useI18nStore.getState().bundle)('App', 'PeekOpenInSidePeek');
}

// isSafeUrl also allows mailto and tel which the host cannot open.
const OPENABLE_SCHEME = /^https?:/i;

export function canOpenExternally(href: string): boolean {
  return OPENABLE_SCHEME.test(href.trim());
}

export interface LinkChipActions {
  open(href: string): void;
  /** Offered only for a link to a note. */
  openInPeek?(href: string): void;
  edit(href: string): void;
  remove(): void;
  copy(href: string): Promise<boolean>;
  hoverChanged(inside: boolean): void;
}

export interface LinkChipHandle {
  show(href: string, anchor: Rect): void;
  hide(): void;
  isOpen(): boolean;
  contains(node: Node): boolean;
  reposition(anchor: Rect): void;
  destroy(): void;
}

function actionButton(icon: string, label: string, run: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `${ROOT}-action`;
  button.title = label;
  button.setAttribute('aria-label', label);
  const markup = getIconMarkup(icon);
  if (markup) button.innerHTML = markup;
  button.addEventListener('click', run);
  return button;
}

// Sits at body level outside ProseMirror content and never takes focus.
export function createLinkChip(actions: LinkChipActions): LinkChipHandle {
  let dom: HTMLElement | null = null;
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  function hide(): void {
    if (copiedTimer !== null) clearTimeout(copiedTimer);
    copiedTimer = null;
    dom?.remove();
    dom = null;
  }

  async function copyHref(href: string, button: HTMLButtonElement): Promise<void> {
    if (!(await actions.copy(href)) || !button.isConnected) return;
    button.classList.add('is-copied');
    button.title = editorText('LinkCopied');
    button.setAttribute('aria-label', button.title);
    const check = getIconMarkup('common/check');
    if (check) button.innerHTML = check;
    copiedTimer = setTimeout(() => {
      if (!button.isConnected) return;
      button.classList.remove('is-copied');
      button.title = editorText('LinkCopy');
      button.setAttribute('aria-label', button.title);
      const copy = getIconMarkup('common/copy');
      if (copy) button.innerHTML = copy;
      copiedTimer = null;
    }, 1400);
  }

  function build(href: string): HTMLElement {
    const card = document.createElement('div');
    card.className = `${ROOT} animate-pop-in`;
    // Keeps ProseMirror from treating the card as document content.
    card.setAttribute('contenteditable', 'false');
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', editorText('LinkActionsLabel'));
    card.addEventListener('pointerenter', () => actions.hoverChanged(true));
    card.addEventListener('pointerleave', () => actions.hoverChanged(false));
    // Keeps the caret in the text when the card is pressed.
    card.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });

    const destination = actionButton('common/globe', editorText('LinkOpen'), () => actions.open(href));
    destination.classList.add(`${ROOT}-destination`);
    destination.disabled = !canOpenExternally(href);
    const address = document.createElement('span');
    address.className = `${ROOT}-href`;
    address.textContent = href.replace(/^https:\/\//i, '').replace(/\/$/, '');
    destination.appendChild(address);

    const peek =
      actions.openInPeek && noteIdOfHref(href) !== null
        ? actionButton('common/panel-right', peekLabel(), () => actions.openInPeek?.(href))
        : null;

    const copy = actionButton('common/copy', editorText('LinkCopy'), () => {
      void copyHref(href, copy);
    });

    const edit = actionButton('common/pencil', editorText('EditLinkTitle'), () => actions.edit(href));
    const remove = actionButton('formatting-toolbar/unlink', editorText('InsertLinkRemoveLink'), () => actions.remove());
    const divider = document.createElement('span');
    divider.className = `${ROOT}-divider`;

    card.append(destination, divider, ...(peek ? [peek] : []), copy, edit, remove);
    return card;
  }

  function place(anchor: Rect): void {
    if (!dom) return;
    const size = { width: dom.offsetWidth, height: dom.offsetHeight };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const { top, left } = placeCard(anchor, size, viewport);
    dom.style.top = `${String(top)}px`;
    dom.style.left = `${String(left)}px`;
  }

  return {
    show(href, anchor): void {
      hide();
      dom = build(href);
      document.body.appendChild(dom);
      place(anchor);
    },
    hide,
    isOpen: () => dom !== null,
    contains: (node) => dom?.contains(node) ?? false,
    reposition: place,
    destroy: hide,
  };
}
