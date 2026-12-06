import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { parseInlineMarkdown } from './markdown';
import { serializeInlineMarkdown } from './markdown-serialize';
import { flattenDisplay } from './spans';
import { defaultTextStyle, type InlineSpan, type TextStyle } from './types';

function rows(spans: readonly InlineSpan[]): string[] {
  return spans.map((span) => {
    if (span.kind === 'equation') return `eq:${span.latex}`;
    if (span.kind === 'fraction') return `fr:${span.numerator}/${span.denominator}${flags(span.style)}`;
    return `${span.text}${flags(span.style)}`;
  });
}

function flags(style: TextStyle): string {
  const on: string[] = [];
  if (style.bold) on.push('b');
  if (style.italic) on.push('i');
  if (style.strikethrough) on.push('s');
  if (style.code) on.push('code');
  if (style.linkUrl !== null) on.push(`link=${style.linkUrl}`);
  return on.length > 0 ? `|${on.join(',')}` : '';
}

describe('empty input', () => {
  it.each([
    ['empty string', ''],
    ['whitespace', '   '],
    ['newlines', '\n\n'],
    ['a thematic break, which contributes no text', '---'],
  ])('yields one empty span for %s', (_label, input) => {
    expect(parseInlineMarkdown(input)).toEqual([{ kind: 'text', text: '', style: defaultTextStyle }]);
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
  ])('yields one empty span for %s', (_label, input) => {
    expect(parseInlineMarkdown(input)).toEqual([{ kind: 'text', text: '', style: defaultTextStyle }]);
  });
});

describe('emphasis', () => {
  it('parses bold', () => {
    expect(rows(parseInlineMarkdown('**loud**'))).toEqual(['loud|b']);
  });

  it.each([
    ['asterisks', '*soft*'],
    ['underscores', '_soft_'],
  ])('parses italic with %s', (_label, input) => {
    expect(rows(parseInlineMarkdown(input))).toEqual(['soft|i']);
  });

  it('parses triple delimiters as both bold and italic', () => {
    expect(rows(parseInlineMarkdown('***both***'))).toEqual(['both|b,i']);
  });

  it('accumulates nested emphasis rather than replacing it', () => {
    expect(rows(parseInlineMarkdown('**a *b* c**'))).toEqual(['a |b', 'b|b,i', ' c|b']);
  });

  it('parses strikethrough', () => {
    expect(rows(parseInlineMarkdown('~~gone~~'))).toEqual(['gone|s']);
  });

  it('treats a single tilde as strikethrough, unlike the C# parser', () => {
    expect(rows(parseInlineMarkdown('~one~'))).toEqual(['one|s']);
  });

  it('leaves an unmatched delimiter as literal text', () => {
    expect(rows(parseInlineMarkdown('2 * 3 * 4'))).toEqual(['2 * 3 * 4']);
  });
});

describe('code', () => {
  it('parses inline code', () => {
    expect(rows(parseInlineMarkdown('run `npm test` now'))).toEqual(['run ', 'npm test|code', ' now']);
  });

  it('does not parse markdown inside code', () => {
    expect(rows(parseInlineMarkdown('`**not bold**`'))).toEqual(['**not bold**|code']);
  });

  it('unwraps a fenced code block to its contents, without the fence', () => {
    expect(rows(parseInlineMarkdown('```ts\nlet x = 1\n```'))).toEqual(['let x = 1']);
  });
});

describe('links', () => {
  it('parses an inline link', () => {
    expect(rows(parseInlineMarkdown('[docs](https://mnemo.app)'))).toEqual([
      'docs|link=https://mnemo.app',
    ]);
  });

  it('parses a bare url as a link', () => {
    expect(rows(parseInlineMarkdown('https://mnemo.app'))).toEqual([
      'https://mnemo.app|link=https://mnemo.app',
    ]);
  });

  it('parses an angle-bracket autolink', () => {
    expect(rows(parseInlineMarkdown('<https://mnemo.app>'))).toEqual([
      'https://mnemo.app|link=https://mnemo.app',
    ]);
  });

  it('normalizes a www host into a url', () => {
    expect(rows(parseInlineMarkdown('[docs](www.mnemo.app)'))).toEqual([
      'docs|link=https://www.mnemo.app',
    ]);
  });

  it('leaves a destination that is not a bare www host alone', () => {
    expect(rows(parseInlineMarkdown('[docs](mnemo.app)'))).toEqual(['docs|link=mnemo.app']);
  });

  it('keeps emphasis inside a link', () => {
    expect(rows(parseInlineMarkdown('[**bold**](https://mnemo.app)'))).toEqual([
      'bold|b,link=https://mnemo.app',
    ]);
  });

  it('drops a link with an empty destination', () => {
    const spans = parseInlineMarkdown('[text]()');
    expect(spans).toEqual([{ kind: 'text', text: 'text', style: defaultTextStyle }]);
    expect((spans[0] as { style: TextStyle }).style.linkUrl).toBeNull();
  });
});

describe('math', () => {
  it('parses inline math into an equation atom', () => {
    expect(rows(parseInlineMarkdown('so $x^2$ then'))).toEqual(['so ', 'eq:x^2', ' then']);
  });

  it('trims the latex', () => {
    expect(rows(parseInlineMarkdown('$  x^2  $'))).toEqual(['eq:x^2']);
  });

  it('drops empty math rather than emitting a blank atom', () => {
    expect(rows(parseInlineMarkdown('a $ $ b'))).toEqual(['a  b']);
  });

  it('gives an equation no style even inside bold', () => {
    const spans = parseInlineMarkdown('**$x^2$**');
    expect(spans).toHaveLength(1);
    expect(spans[0]).toEqual({ kind: 'equation', latex: 'x^2', style: defaultTextStyle });
  });
});

describe('fraction tokens', () => {
  it('parses a fraction token into an atom', () => {
    expect(rows(parseInlineMarkdown(String.raw`add \1/2 cup`))).toEqual(['add ', 'fr:1/2', ' cup']);
  });

  it('parses multi-digit fractions', () => {
    expect(rows(parseInlineMarkdown(String.raw`\12/34`))).toEqual(['fr:12/34']);
  });

  it('parses several in one run', () => {
    expect(rows(parseInlineMarkdown(String.raw`\1/2 and \3/4`))).toEqual([
      'fr:1/2',
      ' and ',
      'fr:3/4',
    ]);
  });

  it('leaves a zero denominator as literal text', () => {
    expect(rows(parseInlineMarkdown(String.raw`\1/0`))).toEqual([String.raw`\1/0`]);
  });

  it('carries the surrounding style onto the atom', () => {
    expect(rows(parseInlineMarkdown(String.raw`**\1/2**`))).toEqual(['fr:1/2|b']);
  });

  it('ignores a slash that is not a fraction token', () => {
    expect(rows(parseInlineMarkdown('and/or'))).toEqual(['and/or']);
  });
});

describe('block flattening', () => {
  it('joins paragraphs with a newline', () => {
    expect(rows(parseInlineMarkdown('one\n\ntwo'))).toEqual(['one\ntwo']);
  });

  it('keeps a hard break inside one block', () => {
    expect(rows(parseInlineMarkdown('one  \ntwo'))).toEqual(['one\ntwo']);
  });

  it('flattens a heading to its text, losing the level', () => {
    expect(rows(parseInlineMarkdown('# Title'))).toEqual(['Title']);
  });

  it('flattens list items to newline-joined lines', () => {
    expect(rows(parseInlineMarkdown('- a\n- b'))).toEqual(['a\nb']);
  });

  it('flattens a nested list', () => {
    expect(rows(parseInlineMarkdown('- a\n  - b'))).toEqual(['a\nb']);
  });

  it('flattens a blockquote', () => {
    expect(rows(parseInlineMarkdown('> quoted'))).toEqual(['quoted']);
  });

  it('keeps emphasis through the flattening', () => {
    expect(rows(parseInlineMarkdown('- **a**\n- b'))).toEqual(['a|b', '\nb']);
  });
});

describe('html', () => {
  it('drops inline html rather than showing the tag', () => {
    expect(rows(parseInlineMarkdown('a <span>x</span> b'))).toEqual(['a x b']);
  });

  it('keeps a tag with no partner as text', () => {
    expect(rows(parseInlineMarkdown('a <span> b'))).toEqual(['a <span> b']);
    expect(rows(parseInlineMarkdown('Use List<T> or **Vec<u8>**'))).toEqual(['Use List<T> or ', 'Vec<u8>|b']);
  });

  const lineBreakVectors = JSON.parse(
    readFileSync(new URL('../../../../Mnemo.Infrastructure.Tests/Notes/inline-line-breaks.json', import.meta.url), 'utf8'),
  ) as { name: string; markdown: string; rows: string[]; written?: string }[];

  it.each(lineBreakVectors)('reads a line break tag: $name', ({ markdown, rows: expected }) => {
    expect(rows(parseInlineMarkdown(markdown))).toEqual(expected);
  });

  it.each(lineBreakVectors.filter((vector) => vector.written !== undefined))(
    'writes an edge break outside the styling: $name',
    ({ markdown, written }) => {
      const spans = parseInlineMarkdown(markdown);
      expect(serializeInlineMarkdown(spans)).toBe(written);
      const again = parseInlineMarkdown(written ?? '');
      expect(flattenDisplay(again)).toBe(flattenDisplay(spans));
      expect(serializeInlineMarkdown(again)).toBe(written);
    },
  );

  it('writes a tag break back as the hard break it reads as', () => {
    const spans = parseInlineMarkdown('one<br>two');
    expect(serializeInlineMarkdown(spans)).toBe('one\\\ntwo');
    expect(rows(parseInlineMarkdown(serializeInlineMarkdown(spans)))).toEqual(['one\ntwo']);
  });
});

describe('normalization', () => {
  it('merges adjacent runs that ended up with the same style', () => {
    expect(rows(parseInlineMarkdown(String.raw`x\1/0y`))).toEqual([String.raw`x\1/0y`]);
  });

  it('produces no zero-length spans', () => {
    for (const span of parseInlineMarkdown('**a** `b` [c](d) $e$')) {
      if (span.kind === 'text') expect(span.text.length).toBeGreaterThan(0);
    }
  });
});
