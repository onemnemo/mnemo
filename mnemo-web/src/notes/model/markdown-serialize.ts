// Ported from the desktop InlineMarkdownSerializer so both apps copy the same markdown.

import { HARD_BREAK } from './hard-break';
import { isTextSpan, type InlineSpan, type TextSpan } from './types';

const embeddedImage = /!\[[^\]]*\]\([^)]+\)(?:\{align=(?:left|center|right)\})?/gi;

const markdownSpecials = new Set(['\\', '*', '_', '~', '`', '[', ']', '<']);

const lineStartSpecials = new Set(['#', '-', '+', '>', '|', '<', '=', '$']);

const orderedMarker = /^\d{1,9}[.)]/;

export function serializeInlineMarkdown(spans: readonly InlineSpan[]): string {
  let out = '';
  for (const span of spans) out += serializeSpan(span);
  return out;
}

function serializeSpan(span: InlineSpan): string {
  switch (span.kind) {
    case 'equation':
      // An empty equation writes nothing since $$ would fence the rest of the document.
      return span.latex.length === 0 ? '' : `$${span.latex}$`;
    case 'fraction':
      return `\\${span.numerator}/${span.denominator}`;
    default:
      return isTextSpan(span) ? serializeTextSpan(span) : '';
  }
}

function serializeTextSpan(span: TextSpan): string {
  if (span.text.length === 0) return '';

  const style = span.style;
  if (style.code) return serializeCodeSpan(span.text);

  // A break at either edge sits outside the styling so no run is left unclosed.
  const [, lead, core, trail] = /^([\r\n]*)([\s\S]*?)([\r\n]*)$/.exec(span.text) ?? [];
  if (!core) return escapePreservingEmbeddedImages(span.text);

  let out = escapePreservingEmbeddedImages(core);
  if (style.bold && style.italic) out = `***${out}***`;
  else if (style.bold) out = `**${out}**`;
  else if (style.italic) out = `*${out}*`;
  if (style.strikethrough) out = `~~${out}~~`;
  if (style.linkUrl) out = `[${out}](${escapeLinkDestination(style.linkUrl)})`;
  return escapePreservingEmbeddedImages(lead) + out + escapePreservingEmbeddedImages(trail);
}

// A newline closes the code span with a hard break and reopens it on the next line.
function serializeCodeSpan(text: string): string {
  if (text.includes('\n') || text.includes('\r')) {
    return text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((piece) => (piece.length > 0 ? serializeCodeSpan(piece) : ''))
      .join(HARD_BREAK);
  }
  const maxRun = maxConsecutiveBackticks(text);
  const fence = '`'.repeat(maxRun + 1);
  const pad = maxRun > 0 ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function maxConsecutiveBackticks(text: string): number {
  let max = 0;
  let run = 0;
  for (const ch of text) {
    if (ch === '`') {
      run += 1;
      if (run > max) max = run;
    } else {
      run = 0;
    }
  }
  return max;
}

function escapeLinkDestination(url: string): string {
  return url.replaceAll('\\', '\\\\').replaceAll(')', '\\)');
}

export function escapeMarkdownText(text: string): string {
  if (text.length === 0) return text;
  const normalized = text.replace(/\r\n?/g, '\n');
  let out = '';
  let lineStart = true;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === '\n') {
      out += HARD_BREAK;
      lineStart = true;
      continue;
    }
    if (lineStart) {
      // Blanks keep the line start since a reader trims them before it looks for a marker.
      if (ch === ' ' || ch === '\t') {
        out += ch;
        continue;
      }
      lineStart = false;
      if (lineStartSpecials.has(ch)) {
        out += `\\${ch}`;
        continue;
      }
      const marker = orderedMarker.exec(normalized.slice(i));
      if (marker) {
        out += `${marker[0].slice(0, -1)}\\${marker[0].slice(-1)}`;
        i += marker[0].length - 1;
        continue;
      }
    }
    out += markdownSpecials.has(ch) ? `\\${ch}` : ch;
  }
  return out;
}

function escapePreservingEmbeddedImages(text: string): string {
  if (text.length === 0) return text;

  embeddedImage.lastIndex = 0;
  const matches = [...text.matchAll(embeddedImage)];
  if (matches.length === 0) return escapeMarkdownText(text);

  let out = '';
  let cursor = 0;
  for (const match of matches) {
    const at = match.index ?? 0;
    if (at > cursor) out += escapeMarkdownText(text.slice(cursor, at));
    out += match[0];
    cursor = at + match[0].length;
  }
  if (cursor < text.length) out += escapeMarkdownText(text.slice(cursor));
  return out;
}
