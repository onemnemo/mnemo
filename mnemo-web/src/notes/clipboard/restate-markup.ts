export const INLINE_TAGS: ReadonlySet<string> = new Set([
  'A', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'CODE', 'SPAN', 'FONT', 'SUB', 'SUP',
  'MARK', 'SMALL', 'ABBR', 'CITE', 'Q', 'TIME', 'VAR', 'KBD', 'SAMP',
]);

export function markerDiv(attribute: string): HTMLElement {
  const element = document.createElement('div');
  element.setAttribute(attribute, '');
  return element;
}

export const emptyLine = (): HTMLElement => markerDiv('data-line');
