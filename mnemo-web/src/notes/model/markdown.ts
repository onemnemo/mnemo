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

export function parseInlineMarkdown(markdown: string | null | undefined): InlineSpan[] {
  if (!markdown) return [plainSpan('')];

  // A trailing break is a literal backslash to CommonMark so it is restored as a newline.
  const { text, breaks } = splitTrailingBreaks(markdown);
  return spansOf(processor.parse(text) as Root, breaks);
}

export function oneParagraphSpans(markdown: string): InlineSpan[] | null {
  const { text, breaks } = splitTrailingBreaks(markdown);
  const root = processor.parse(text) as Root;
  return root.children.length === 1 && root.children[0].type === 'paragraph' ? spansOf(root, breaks) : null;
}

function spansOf(root: Root, breaks: number): InlineSpan[] {
  const spans: InlineSpan[] = [];

  root.children.forEach((block, index) => {
    if (index > 0) spans.push(plainSpan('\n'));
    visitBlock(block, spans);
  });

  if (breaks > 0) spans.push(plainSpan('\n'.repeat(breaks)));

  return normalizeSpans(spans);
}

function visitBlock(node: MdastNode, spans: InlineSpan[]): void {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
      visitChildren(node, defaultTextStyle, spans);
      break;

    case 'code':
      spans.push(plainSpan(node.value));
      break;

    case 'thematicBreak':
      break;

    case 'blockquote':
    case 'list':
    case 'listItem':
      visitBlockContainer(node, spans);
      break;

    default:
      if ('children' in node) visitChildren(node, defaultTextStyle, spans);
      break;
  }
}

function visitBlockContainer(node: MdastParent, spans: InlineSpan[]): void {
  node.children.forEach((child, index) => {
    if (index > 0) spans.push(plainSpan('\n'));
    visitBlock(child, spans);
  });
}

function visitChildren(node: MdastParent, style: TextStyle, spans: InlineSpan[]): void {
  for (const child of node.children) visitInline(child, style, spans);
}

function visitInline(node: MdastNode, style: TextStyle, spans: InlineSpan[]): void {
  switch (node.type) {
    case 'text':
      if (node.value.length > 0) pushTextWithFractions(node.value, style, spans);
      break;

    case 'inlineCode':
      spans.push({ kind: 'text', text: node.value, style: setFormat(style, 'code') });
      break;

    case 'strong':
      visitChildren(node, setFormat(style, 'bold'), spans);
      break;

    case 'emphasis':
      visitChildren(node, setFormat(style, 'italic'), spans);
      break;

    case 'delete':
      visitChildren(node, setFormat(style, 'strike'), spans);
      break;

    // A hard break is a newline inside one block. It is not a block boundary.
    case 'break':
      spans.push({ kind: 'text', text: '\n', style });
      break;

    case 'link': {
      const href = node.url ? normalizeUrl(node.url) : '';
      visitChildren(node, href ? setFormat(style, 'link', href) : style, spans);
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
      if (lineBreakTag.test(node.value)) spans.push({ kind: 'text', text: '\n', style });
      break;

    default:
      if ('children' in node) visitChildren(node, style, spans);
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
