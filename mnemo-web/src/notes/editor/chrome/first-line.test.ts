// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CHROME_HEIGHT, rowTopForLine } from './chrome-row';
import { firstLineBox, rowReserve } from './first-line';

/**
 * jsdom lays nothing out, so the boxes are written on the markup: `data-r="top,height"` is an
 * element's own rect and `data-t="top,height"` is the rect of the text it holds directly.
 */
function pair(value: string | null): { top: number; height: number } {
  const [top = 0, height = 0] = (value ?? '').split(',').map(Number);
  return { top, height };
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { top, height } = pair(this.getAttribute('data-r'));
    return new DOMRect(0, top, 100, height);
  });
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value(this: Range) {
      const owner = this.startContainer.parentElement;
      const { top, height } = pair(owner?.getAttribute('data-t') ?? null);
      return height > 0 ? [new DOMRect(0, top, 50, height)] : [];
    },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete (Range.prototype as { getClientRects?: unknown }).getClientRects;
  document.body.replaceChildren();
});

function block(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  const el = host.firstElementChild;
  if (!(el instanceof HTMLElement)) throw new Error('no block');
  return el;
}

/** Each block type, the markup it draws, and the line the row has to centre on. */
const TYPES: [string, string, { top: number; height: number }][] = [
  [
    'heading one, on its text and not the taller line box',
    '<h1 data-r="100,42"><div data-line data-r="100,42"><strong data-t="103,34">Heading</strong></div></h1>',
    { top: 103, height: 34 },
  ],
  [
    'heading two',
    '<h2 data-r="100,36"><div data-line data-r="100,36"><strong data-t="101,29">Heading</strong></div></h2>',
    { top: 101, height: 29 },
  ],
  [
    'heading three',
    '<h3 data-r="100,26"><div data-line data-r="100,26"><strong data-t="102,20">Heading</strong></div></h3>',
    { top: 102, height: 20 },
  ],
  [
    'heading four',
    '<h4 data-r="100,24"><div data-line data-r="100,24"><strong data-t="102,20">Heading</strong></div></h4>',
    { top: 102, height: 20 },
  ],
  [
    'paragraph',
    '<p data-r="100,26"><span data-line data-r="100,26"><span data-t="104,19">text</span></span></p>',
    { top: 104, height: 19 },
  ],
  [
    'quote, inside its padding',
    '<blockquote data-r="100,30"><div data-line data-r="102,26"><span data-t="105,19">text</span></div></blockquote>',
    { top: 105, height: 19 },
  ],
  [
    'callout, on the body text and not the glyph',
    '<aside data-callout data-r="100,54"><button data-r="114,24"></button><div><div data-line data-r="114,26"><span data-t="117,19">text</span></div></div></aside>',
    { top: 117, height: 19 },
  ],
  [
    'list item, on its own line and not the nested item below',
    '<li data-bullet data-r="100,53"><div data-line data-r="100,26"><span data-t="104,19">text</span></div><li data-bullet data-r="126,26"><div data-line data-r="126,26"><span data-t="130,19">nested</span></li></li>',
    { top: 104, height: 19 },
  ],
  [
    'checklist item, past its box',
    '<li data-checklist data-r="100,26"><button data-r="105,17"></button><div><div data-line data-r="100,26"><span data-t="104,19">task</span></div></div></li>',
    { top: 104, height: 19 },
  ],
  [
    'empty paragraph, on its line box',
    '<p data-r="100,26"><span data-line data-r="100,26"><br></span></p>',
    { top: 100, height: 26 },
  ],
  [
    'code block, on the header strip and not the first source line',
    '<div class="notes-code" data-r="100,114"><div class="notes-code-chrome" data-r="100,36"></div><pre><div data-code-line data-r="136,21"><span data-t="138,17">code</span></div></pre></div>',
    { top: 100, height: 36 },
  ],
  [
    'code block with no header, on the first source line',
    '<div class="notes-code" data-r="100,80"><div class="notes-code-chrome" data-r="0,0"></div><pre><div data-code-line data-r="106,21"><span data-t="108,17">code</span></div></pre></div>',
    { top: 108, height: 17 },
  ],
  [
    'table, on the first cell and not the hidden table line',
    '<div class="notes-table" data-r="79,156"><div data-line data-r="0,0"></div><div data-table-cell data-r="100,38"><div data-line data-r="108,23"><span data-t="110,19">Stage</span></div></div></div>',
    { top: 110, height: 19 },
  ],
  [
    'equation, on the drawn formula',
    '<div class="notes-equation-block" data-r="100,36"><span class="katex-display" data-r="106,24"></span></div>',
    { top: 106, height: 24 },
  ],
  [
    'empty equation, on the top of the block',
    '<div class="notes-equation-block" data-r="100,60"></div>',
    { top: 100, height: CHROME_HEIGHT },
  ],
  ['divider, on the rule itself', '<hr data-r="116,1">', { top: 116, height: 1 }],
  [
    'image, on the picture and not its caption',
    '<figure data-image="x.png" data-r="100,400"><div class="notes-image-media" data-r="100,360"></div><div data-line data-r="470,26"><span data-t="472,19">caption</span></div></figure>',
    { top: 100, height: CHROME_HEIGHT },
  ],
  [
    'two columns, on their own top edge',
    '<div data-two-column data-r="100,200"><div data-line data-r="0,0"></div><div data-column><div><div data-line data-r="106,26"><span data-t="110,19">x</span></div></div></div></div>',
    { top: 100, height: CHROME_HEIGHT },
  ],
];

describe('firstLineBox', () => {
  it.each(TYPES)('reads the first line of a %s', (_name, html, line) => {
    expect(firstLineBox(block(html))).toEqual(line);
  });

  it.each(TYPES)('centres the row on the first line of a %s', (_name, html, line) => {
    const row = rowTopForLine(firstLineBox(block(html)), CHROME_HEIGHT);
    expect(row + CHROME_HEIGHT / 2).toBeCloseTo(line.top + line.height / 2, 5);
  });
});

describe('rowReserve', () => {
  const table = '<div class="notes-table"></div>';

  it('keeps a table at the page margin clear of its row handle', () => {
    expect(rowReserve(block(table))).toBe(12);
  });

  it('asks nothing of a table in the first column, nor of other blocks', () => {
    const host = block(`<div data-two-column><div data-column>${table}</div><div data-column><p></p></div></div>`);
    const first = host.querySelector<HTMLElement>('.notes-table');
    expect(rowReserve(first as HTMLElement)).toBe(12);
    expect(rowReserve(block('<p></p>'))).toBe(0);
  });

  it('drops the reserve for a table in a later column, where the row is already over the gap', () => {
    const host = block(`<div data-two-column><div data-column><p></p></div><div class="splitter"></div><div data-column>${table}</div></div>`);
    expect(rowReserve(host.querySelector<HTMLElement>('.notes-table') as HTMLElement)).toBe(0);
  });
});
