import type { MarkSpec } from 'prosemirror-model';
import type { AnyMarkModule, MarkModule } from '../registry/types';
import type { TextStyle } from '../../model/types';
import { isSafeUrl } from './safe-url';

function defineMark<K extends keyof TextStyle>(module: MarkModule<K>): AnyMarkModule {
  return module as AnyMarkModule;
}

function flagMark(
  markName: string,
  styleKey: keyof TextStyle,
  spec: MarkSpec,
  markdown?: { open: string; close: string },
): AnyMarkModule {
  return defineMark({ markName, styleKey, mark: spec, markdown });
}

export const strongMark = flagMark(
  'strong',
  'bold',
  {
    parseDOM: [
      { tag: 'strong' },
      { tag: 'b', getAttrs: (n) => (n as HTMLElement).style.fontWeight !== 'normal' && null },
      { style: 'font-weight=bold' },
      { style: 'font-weight=700' },
    ],
    toDOM: () => ['strong', 0],
  },
  { open: '**', close: '**' },
);

export const emMark = flagMark(
  'em',
  'italic',
  {
    parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
    toDOM: () => ['em', 0],
  },
  { open: '*', close: '*' },
);

export const underlineMark = flagMark('underline', 'underline', {
  parseDOM: [{ tag: 'u' }, { style: 'text-decoration=underline' }],
  toDOM: () => ['u', 0],
});

export const strikeMark = flagMark(
  'strike',
  'strikethrough',
  {
    parseDOM: [{ tag: 's' }, { tag: 'del' }, { style: 'text-decoration=line-through' }],
    toDOM: () => ['s', 0],
  },
  { open: '~~', close: '~~' },
);

export const codeMark = flagMark(
  'codeMark',
  'code',
  {
    // No excludes here because excluding would drop bold or code on the first round trip.
    parseDOM: [{ tag: 'code' }],
    toDOM: () => ['code', 0],
  },
  { open: '`', close: '`' },
);

export const highlightMark = flagMark('highlight', 'highlight', {
  parseDOM: [{ tag: 'mark' }],
  toDOM: () => ['mark', 0],
});

function swatchMark(
  markName: string,
  styleKey: 'backgroundColor' | 'foregroundColor',
  domAttr: string,
): AnyMarkModule {
  return defineMark<typeof styleKey>({
    markName,
    styleKey,
    mark: {
      attrs: { token: {} },
      parseDOM: [
        {
          tag: `span[${domAttr}]`,
          getAttrs: (n) => ({ token: (n as HTMLElement).getAttribute(domAttr) ?? '' }),
        },
      ],
      toDOM: (mark) => ['span', { [domAttr]: String(mark.attrs.token) }, 0],
    },
    toAttrs: (value) => (value === null || value === '' ? null : { token: value }),
    fromAttrs: (attrs) => (typeof attrs.token === 'string' && attrs.token !== '' ? attrs.token : null),
  });
}

export const bgSwatchMark = swatchMark('bgSwatch', 'backgroundColor', 'data-bg-swatch');

export const fgSwatchMark = swatchMark('fgSwatch', 'foregroundColor', 'data-fg-swatch');

export const linkMark = defineMark<'linkUrl'>({
  markName: 'link',
  styleKey: 'linkUrl',
  mark: {
    attrs: { href: {} },
    // Two adjacent spans with different hrefs stay two links.
    inclusive: false,
    parseDOM: [
      {
        tag: 'a[href]',
        getAttrs: (n) => {
          const href = (n as HTMLElement).getAttribute('href') ?? '';
          return isSafeUrl(href) ? { href } : false;
        },
      },
    ],
    // The render time check covers every path since a clipboard payload can skip the parse rule.
    toDOM: (mark) => {
      const href = String(mark.attrs.href);
      return isSafeUrl(href)
        ? ['a', { href, rel: 'noopener noreferrer' }, 0]
        : ['a', { rel: 'noopener noreferrer' }, 0];
    },
  },
  toAttrs: (value) => (value === null || value === '' ? null : { href: value }),
  fromAttrs: (attrs) => (typeof attrs.href === 'string' && attrs.href !== '' ? attrs.href : null),
});

export const noAutoLinkMark = flagMark('noAutoLink', 'suppressAutoLink', {
  inclusive: false,
  parseDOM: [{ tag: 'span[data-no-autolink]' }],
  // Must output an element so a copy and paste keeps the suppression.
  toDOM: () => ['span', { 'data-no-autolink': '' }, 0],
});

// Do not set excludes here since addToSet would drop sub when sup follows it.
export const subMark = flagMark('sub', 'subscript', {
  parseDOM: [{ tag: 'sub' }],
  toDOM: () => ['sub', 0],
});

export const supMark = flagMark('sup', 'superscript', {
  parseDOM: [{ tag: 'sup' }],
  toDOM: () => ['sup', 0],
});

// Order defines mark rank and mark rank defines canonical serialization.
export const markModules: readonly AnyMarkModule[] = [
  codeMark,
  strongMark,
  emMark,
  subMark,
  supMark,
  underlineMark,
  strikeMark,
  highlightMark,
  bgSwatchMark,
  fgSwatchMark,
  linkMark,
  noAutoLinkMark,
];
