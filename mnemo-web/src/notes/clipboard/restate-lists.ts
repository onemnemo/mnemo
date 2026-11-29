import { isCheckbox } from './html-sanitize';
import { emptyLine, INLINE_TAGS } from './restate-markup';

const LIST_TAGS: ReadonlySet<string> = new Set(['UL', 'OL']);

const WRAPPER_TAGS: ReadonlySet<string> = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6']);

export function restateLists(fragment: DocumentFragment): void {
  // Outermost only. A nested list is restated by the walk from its parent.
  const outermost = Array.from(fragment.querySelectorAll('ul, ol')).filter(
    (list) => !list.parentElement?.closest('ul, ol'),
  );
  for (const list of outermost) list.replaceWith(...restatedList(list));
}

function restatedList(list: Element): Node[] {
  const numbered = list.tagName === 'OL';
  const out: Node[] = [];
  for (const child of Array.from(list.children)) {
    if (child.tagName === 'LI') {
      out.push(restatedItem(child, numbered));
    } else if (LIST_TAGS.has(child.tagName)) {
      const nested = restatedList(child);
      const previous = out[out.length - 1];
      if (previous instanceof HTMLElement && previous.tagName === 'LI') previous.append(...nested);
      else out.push(...nested);
    } else {
      out.push(child);
    }
  }
  return out;
}

function restatedItem(li: Element, numbered: boolean): HTMLElement {
  const item = document.createElement('li');
  const checkbox = leadingCheckbox(li);
  if (checkbox) {
    item.setAttribute('data-checklist', '');
    item.setAttribute('data-checked', String(checkbox.hasAttribute('checked')));
    checkbox.remove();
  } else {
    item.setAttribute(numbered ? 'data-numbered' : 'data-bullet', '');
  }

  const line = emptyLine();
  item.append(line);
  fillItem(item, line, li);
  return item;
}

function leadingCheckbox(li: Element): Element | null {
  let node: ChildNode | null = li.firstChild;
  while (node && node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() === '') {
    node = node.nextSibling;
  }
  if (!(node instanceof Element)) return null;
  if (WRAPPER_TAGS.has(node.tagName)) return leadingCheckbox(node);
  return isCheckbox(node) ? node : null;
}

// Inline content after a block child opens a new paragraph.
function fillItem(item: HTMLElement, line: HTMLElement, source: Element): void {
  let target: HTMLElement | null = line;

  const inline = (): HTMLElement => {
    if (target === null) {
      target = document.createElement('p');
      item.append(target);
    }
    return target;
  };

  const opensLine = (): boolean => target === line && line.childNodes.length === 0;

  const take = (from: Element): void => {
    for (const child of Array.from(from.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        // Whitespace between two blocks is layout and not a paragraph of its own.
        if (target === null && (child.textContent ?? '').trim() === '') continue;
        inline().append(child);
      } else if (!(child instanceof Element)) {
        continue;
      } else if (LIST_TAGS.has(child.tagName)) {
        item.append(...restatedList(child));
        target = null;
      } else if (child.tagName === 'BR') {
        inline().append('\n');
      } else if (isCheckbox(child)) {
        continue;
      } else if (INLINE_TAGS.has(child.tagName)) {
        inline().append(child);
      } else if (opensLine() && WRAPPER_TAGS.has(child.tagName)) {
        take(child);
      } else {
        item.append(child);
        target = null;
      }
    }
  };

  take(source);
}
