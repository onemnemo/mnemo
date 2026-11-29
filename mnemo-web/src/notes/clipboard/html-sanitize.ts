// Remote loads still happen on parse so HTML is parsed into an inert template and dangerous nodes are stripped first.

import { isSafeUrl } from '../editor/schema/safe-url';

const MAX_HTML_LENGTH = 2_000_000;
const MAX_NODES = 20_000;
const MAX_DEPTH = 64;

// A tag this long makes the HTML parser quadratic so it is rejected before parsing.
const OVERLONG_TAG = /<[^>]{65536,}/;

const XHTML_NS = 'http://www.w3.org/1999/xhtml';

// Images are dropped rather than hotlinked. A checkbox survives because a task list uses it.
const DROP_ELEMENTS: ReadonlySet<string> = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE', 'HEAD', 'META', 'LINK', 'BASE',
  'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'PORTAL',
  'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'OPTION',
  'IMG', 'PICTURE', 'SOURCE', 'SVG', 'MATH', 'CANVAS', 'VIDEO', 'AUDIO', 'TRACK',
]);

export type SanitizeOutcome = { readonly fragment: DocumentFragment } | { readonly tooLarge: true };

export function sanitizeExternalHtml(html: string): SanitizeOutcome {
  if (html.length > MAX_HTML_LENGTH || OVERLONG_TAG.test(html)) return { tooLarge: true };

  const template = document.createElement('template');
  template.innerHTML = html;

  const budget = { nodes: 0 };
  if (!scrub(template.content, 0, budget)) return { tooLarge: true };
  return { fragment: template.content };
}

function scrub(parent: ParentNode, depth: number, budget: { nodes: number }): boolean {
  if (depth > MAX_DEPTH) return false;

  const doomed: Element[] = [];
  for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
    if (++budget.nodes > MAX_NODES) return false;
    // Foreign-namespace roots are dropped whole because a case-blind tag check would miss them.
    if (child.namespaceURI !== XHTML_NS || (DROP_ELEMENTS.has(child.tagName.toUpperCase()) && !isCheckbox(child))) {
      doomed.push(child);
      continue;
    }
    // Attributes count against the budget too because one element can hold many.
    budget.nodes += child.attributes.length;
    if (budget.nodes > MAX_NODES) return false;
    if (isCheckbox(child)) scrubCheckbox(child);
    else scrubAttributes(child);
    if (!scrub(child, depth + 1, budget)) return false;
  }
  // Removed after the walk so the live sibling chain is not mutated mid-iteration.
  for (const element of doomed) element.remove();
  return true;
}

export function isCheckbox(element: Element): boolean {
  return (
    element.tagName.toUpperCase() === 'INPUT' &&
    (element.getAttribute('type') ?? '').trim().toLowerCase() === 'checkbox'
  );
}

function scrubCheckbox(element: Element): void {
  const checked = element.hasAttribute('checked');
  for (const attr of Array.from(element.attributes)) element.removeAttribute(attr.name);
  element.setAttribute('type', 'checkbox');
  if (checked) element.setAttribute('checked', '');
}

function scrubAttributes(element: Element): void {
  for (const attr of Array.from(element.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on')) {
      element.removeAttribute(attr.name);
    } else if (name === 'href') {
      if (!isSafeUrl(attr.value)) element.removeAttribute(attr.name);
    } else if (
      name === 'src' || name === 'srcset' || name === 'xlink:href' ||
      name === 'background' || name === 'action' || name === 'formaction'
    ) {
      element.removeAttribute(attr.name);
    }
  }
}
