import type { Nodes as MdastNode, Parents as MdastParent, Root } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import { normalizeUrl } from './autolink';
import { setFormat } from './format';
import { splitTrailingBreaks } from './hard-break';
import { normalizeSpans, plainSpan } from './spans';
import { defaultTextStyle, type InlineSpan, type TextStyle } from './types';

// A backslash before a digit is not a CommonMark escape so the parser keeps it in a text node.
const fractionToken = /\\(\d+)\/(\d+)/g;

const lineBreakTag = /^<br\s*\/?>$/i;

const processor = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

/** Tag names opened and closed anywhere in one document, since its blocks are parsed one at a time. */
export interface HtmlTagIndex {
  readonly opened: ReadonlySet<string>;
  readonly closed: ReadonlySet<string>;
}

const tagToken = /<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s/>])/g;
const tagHead = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)/;
const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

export function indexHtmlTags(markdown: string): HtmlTagIndex {
  const opened = new Set<string>();
  const closed = new Set<string>();
  for (const match of markdown.matchAll(tagToken)) (match[1] ? closed : opened).add(match[2].toLowerCase());
  return { opened, closed };
}

// CommonMark reads the <T> of List<T> as a tag. A tag with no partner anywhere in the document stays text.
function readsAsHtml(value: string, tags: HtmlTagIndex): boolean {
  const head = tagHead.exec(value);
  if (!head) return true;
  const name = head[2].toLowerCase();
  if (head[1]) return tags.opened.has(name);
  return voidTags.has(name) || value.endsWith('/>') || tags.closed.has(name);
}

export function parseInlineMarkdown(markdown: string | null | undefined, tags?: HtmlTagIndex): InlineSpan[] {
  if (!markdown) return [plainSpan('')];

  // A trailing break is a literal backslash to CommonMark so it is restored as a newline.
  const { text, breaks } = splitTrailingBreaks(markdown);
  return spansOf(processor.parse(text) as Root, breaks, tags ?? indexHtmlTags(text));
}

export function oneParagraphSpans(markdown: string, tags?: HtmlTagIndex): InlineSpan[] | null {
  const { text, breaks } = splitTrailingBreaks(markdown);
  const root = processor.parse(text) as Root;
  return root.children.length === 1 && root.children[0].type === 'paragraph'
    ? spansOf(root, breaks, tags ?? indexHtmlTags(text))
    : null;
}

function spansOf(root: Root, breaks: number, tags: HtmlTagIndex): InlineSpan[] {
  const spans: InlineSpan[] = [];

  root.children.forEach((block, index) => {
    if (index > 0) spans.push(plainSpan('\n'));
    visitBlock(block, spans, tags);
  });

  if (breaks > 0) spans.push(plainSpan('\n'.repeat(breaks)));

  return normalizeSpans(spans);
}

function visitBlock(node: MdastNode, spans: InlineSpan[], tags: HtmlTagIndex): void {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      visitChildren(node, defaultTextStyle, spans, tags);
      break;

    case 'code':
      spans.push(plainSpan(node.value));
      break;

    case 'thematicBreak':
      break;

    case 'blockquote':
    case 'list':
    case 'listItem':
      visitBlockContainer(node, spans, tags);
      break;

    default:
      if ('children' in node) visitChildren(node, defaultTextStyle, spans, tags);
      break;
  }
}

function visitBlockContainer(node: MdastParent, spans: InlineSpan[], tags: HtmlTagIndex): void {
  node.children.forEach((child, index) => {
    if (index > 0) spans.push(plainSpan('\n'));
    visitBlock(child, spans, tags);
  });
}

function visitChildren(node: MdastParent, style: TextStyle, spans: InlineSpan[], tags: HtmlTagIndex): void {
  for (const child of node.children) visitInline(child, style, spans, tags);
}

function visitInline(node: MdastNode, style: TextStyle, spans: InlineSpan[], tags: HtmlTagIndex): void {
  switch (node.type) {
    case 'text':
      if (node.value.length > 0) pushTextWithFractions(node.value, style, spans);
      break;

    case 'inlineCode':
      spans.push({ kind: 'text', text: node.value, style: setFormat(style, 'code') });
      break;

    case 'strong':
      visitChildren(node, setFormat(style, 'bold'), spans, tags);
      break;

    case 'emphasis':
      visitChildren(node, setFormat(style, 'italic'), spans, tags);
      break;

    case 'delete':
      visitChildren(node, setFormat(style, 'strike'), spans, tags);
      break;

    // A hard break is a newline inside one block. It is not a block boundary.
    case 'break':
      spans.push({ kind: 'text', text: '\n', style });
      break;

    case 'link': {
      const href = node.url ? normalizeUrl(node.url) : '';
      visitChildren(node, href ? setFormat(style, 'link', href) : style, spans, tags);
      break;
    }

    case 'inlineMath': {
      const latex = node.value.trim();
      if (latex.length > 0) spans.push({ kind: 'equation', latex, style: { ...defaultTextStyle } });
      break;
    }

    case 'image':
      if (node.alt) pushTextWithFractions(node.alt, style, spans);
      break;

    case 'html':
      if (!readsAsHtml(node.value, tags)) pushTextWithFractions(node.value, style, spans);
      else if (lineBreakTag.test(node.value)) spans.push({ kind: 'text', text: '\n', style });
      break;

    default:
      if ('children' in node) visitChildren(node, style, spans, tags);
      break;
  }
}

function pushTextWithFractions(text: string, style: TextStyle, spans: InlineSpan[]): void {
  let pos = 0;
  fractionToken.lastIndex = 0;

  for (const match of text.matchAll(fractionToken)) {
    const at = match.index;
    if (at > pos) spans.push({ kind: 'text', text: text.slice(pos, at), style });

    const numerator = Number(match[1]);
    const denominator = Number(match[2]);
    if (Number.isSafeInteger(numerator) && Number.isSafeInteger(denominator) && denominator > 0) {
      spans.push({ kind: 'fraction', numerator, denominator, style });
    } else {
      spans.push({ kind: 'text', text: match[0], style });
    }

    pos = at + match[0].length;
  }

  if (pos < text.length) spans.push({ kind: 'text', text: text.slice(pos), style });
}
