import { caretLength, flattenDisplay, normalizeSpans, plainSpan, spanCaretLength } from './spans';
import { defaultTextStyle, isTextSpan, type InlineSpan, type TextStyle } from './types';

// Mirrors Mnemo.Core InlineFormatKind member for member.
export type InlineFormat =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'highlight'
  | 'bg'
  | 'fg'
  | 'code'
  | 'sub'
  | 'sup'
  | 'link'
  | 'equation';

export function hasFormat(style: TextStyle, kind: InlineFormat): boolean {
  switch (kind) {
    case 'bold': return style.bold;
    case 'italic': return style.italic;
    case 'underline': return style.underline;
    case 'strike': return style.strikethrough;
    case 'highlight': return style.highlight;
    case 'bg': return style.backgroundColor != null;
    case 'fg': return style.foregroundColor != null;
    case 'code': return style.code;
    case 'sub': return style.subscript;
    case 'sup': return style.superscript;
    case 'link': return style.linkUrl != null;
    case 'equation': return false;
  }
}

export function setFormat(style: TextStyle, kind: InlineFormat, color?: string | null): TextStyle {
  const c = color ?? null;
  switch (kind) {
    case 'bold': return { ...style, bold: true };
    case 'italic': return { ...style, italic: true };
    case 'underline': return { ...style, underline: true };
    case 'strike': return { ...style, strikethrough: true };
    case 'code': return { ...style, code: true };
    case 'highlight': return { ...style, highlight: true };
    case 'bg': return { ...style, backgroundColor: c };
    case 'fg': return { ...style, foregroundColor: c };
    case 'link': return { ...style, linkUrl: c, suppressAutoLink: false };
    case 'sub': return { ...style, subscript: true, superscript: false };
    case 'sup': return { ...style, superscript: true, subscript: false };
    case 'equation': return style;
  }
}

export function clearFormat(style: TextStyle, kind: InlineFormat): TextStyle {
  switch (kind) {
    case 'bold': return { ...style, bold: false };
    case 'italic': return { ...style, italic: false };
    case 'underline': return { ...style, underline: false };
    case 'strike': return { ...style, strikethrough: false };
    case 'code': return { ...style, code: false };
    case 'highlight': return { ...style, highlight: false };
    case 'bg': return { ...style, backgroundColor: null };
    case 'fg': return { ...style, foregroundColor: null };
    case 'link':
      // Sets suppressAutoLink so autolink does not re-add the URL.
      return style.linkUrl != null ? { ...style, linkUrl: null, suppressAutoLink: true } : style;
    case 'sub': return { ...style, subscript: false };
    case 'sup': return { ...style, superscript: false };
    case 'equation': return style;
  }
}

export function toggleFormat(style: TextStyle, kind: InlineFormat, color?: string | null): TextStyle {
  const c = color ?? null;
  switch (kind) {
    case 'bold': return { ...style, bold: !style.bold };
    case 'italic': return { ...style, italic: !style.italic };
    case 'underline': return { ...style, underline: !style.underline };
    case 'strike': return { ...style, strikethrough: !style.strikethrough };
    case 'code': return { ...style, code: !style.code };
    case 'highlight': return { ...style, highlight: !style.highlight };
    case 'bg': return { ...style, backgroundColor: style.backgroundColor === c ? null : c };
    case 'fg': return { ...style, foregroundColor: style.foregroundColor === c ? null : c };
    case 'link':
      // Toggle only clears a link since setting one needs a URL.
      return style.linkUrl != null ? { ...style, linkUrl: null, suppressAutoLink: true } : style;
    case 'sub': return { ...style, subscript: !style.subscript, superscript: style.subscript ? style.superscript : false };
    case 'sup': return { ...style, superscript: !style.superscript, subscript: style.superscript ? style.subscript : false };
    case 'equation': return style;
  }
}

export function withStyle(span: InlineSpan, style: TextStyle): InlineSpan {
  return { ...span, style };
}

// An atom is one caret unit so any overlap counts as full coverage.
export function sliceSpans(spans: readonly InlineSpan[], start: number, end: number): InlineSpan[] {
  if (spans.length === 0 || start >= end) return [];

  const total = caretLength(spans);
  const clampedStart = Math.min(Math.max(start, 0), total);
  const clampedEnd = Math.min(Math.max(end, 0), total);
  if (clampedStart >= clampedEnd) return [];

  const result: InlineSpan[] = [];
  let offset = 0;
  for (const span of spans) {
    const runEnd = offset + spanCaretLength(span);
    const segStart = Math.max(clampedStart, offset);
    const segEnd = Math.min(clampedEnd, runEnd);
    if (segStart < segEnd) {
      if (isTextSpan(span)) {
        result.push(plainSpan(span.text.slice(segStart - offset, segEnd - offset), span.style));
      } else {
        result.push(span);
      }
    }
    offset = runEnd;
  }

  return normalizeSpans(result);
}

export function splitAt(spans: readonly InlineSpan[], start: number, end: number): InlineSpan[] {
  const result: InlineSpan[] = [];
  let offset = 0;

  for (const span of spans) {
    const runEnd = offset + spanCaretLength(span);
    const splitStart = start - offset;
    const splitEnd = end - offset;

    if (isTextSpan(span)) {
      const text = span.text;
      if (splitStart > 0 && splitStart < text.length && splitEnd > 0) {
        result.push(plainSpan(text.slice(0, splitStart), span.style));
        if (splitEnd > splitStart && splitEnd < text.length) {
          result.push(plainSpan(text.slice(splitStart, splitEnd), span.style));
          result.push(plainSpan(text.slice(splitEnd), span.style));
        } else {
          result.push(plainSpan(text.slice(splitStart), span.style));
        }
      } else if (splitEnd > 0 && splitEnd < text.length && splitStart <= 0) {
        result.push(plainSpan(text.slice(0, splitEnd), span.style));
        result.push(plainSpan(text.slice(splitEnd), span.style));
      } else {
        result.push(span);
      }
    } else {
      result.push(span);
    }

    offset = runEnd;
  }

  return result;
}

export function rangeHasFormat(
  spans: readonly InlineSpan[],
  start: number,
  end: number,
  kind: InlineFormat,
  color?: string | null,
): boolean {
  const c = color ?? null;
  let offset = 0;
  for (const span of spans) {
    const runEnd = offset + spanCaretLength(span);
    if (offset < end && runEnd > start) {
      if (kind === 'bg') {
        if (span.style.backgroundColor !== c) return false;
      } else if (kind === 'fg') {
        if (span.style.foregroundColor !== c) return false;
      } else if (!hasFormat(span.style, kind)) {
        return false;
      }
    }
    offset = runEnd;
  }
  return true;
}

export function replaceRange(
  spans: readonly InlineSpan[],
  start: number,
  end: number,
  insertion: readonly InlineSpan[],
): InlineSpan[] {
  const total = caretLength(spans);
  let s = Math.min(Math.max(start, 0), total);
  let e = Math.min(Math.max(end, 0), total);
  if (s > e) [s, e] = [e, s];

  const head = sliceSpans(spans, 0, s);
  const tail = sliceSpans(spans, e, total);
  return normalizeSpans([...head, ...insertion, ...tail]);
}

export function forceSubSup(
  spans: readonly InlineSpan[],
  start: number,
  end: number,
  sub: boolean,
  sup: boolean,
): InlineSpan[] {
  if (spans.length === 0 || start >= end) return [...spans];

  const split = splitAt(spans, start, end);
  const result: InlineSpan[] = [];
  let offset = 0;
  for (const span of split) {
    const runEnd = offset + spanCaretLength(span);
    if (offset < end && runEnd > start) {
      result.push(withStyle(span, { ...span.style, subscript: sub, superscript: sup }));
    } else {
      result.push(span);
    }
    offset = runEnd;
  }
  return normalizeSpans(result);
}

export function normalizeEquationLatex(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) return '';
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function applyEquation(
  spans: readonly InlineSpan[],
  start: number,
  end: number,
  latex: string | null,
): InlineSpan[] {
  const selected = sliceSpans(spans, start, end);
  if (selected.length === 1 && selected[0].kind === 'equation') {
    return replaceRange(spans, start, end, [plainSpan(selected[0].latex)]);
  }

  // Uses display text so atom placeholders stay out of the latex. Differs from Mnemo.Core.
  const source = latex ?? normalizeEquationLatex(flattenDisplay(selected));
  return replaceRange(spans, start, end, [{ kind: 'equation', latex: source, style: defaultTextStyle }]);
}

export function applyFormat(
  spans: readonly InlineSpan[],
  start: number,
  end: number,
  kind: InlineFormat,
  color?: string | null,
): InlineSpan[] {
  if (spans.length === 0 || start < 0 || end <= start) return [...spans];

  const c = color ?? null;
  if (kind === 'equation') return applyEquation(spans, start, end, c);

  const split = splitAt(spans, start, end);
  const allHave = rangeHasFormat(split, start, end, kind, c);

  const result: InlineSpan[] = [];
  let offset = 0;
  for (const span of split) {
    const runEnd = offset + spanCaretLength(span);
    if (offset < end && runEnd > start) {
      const style =
        kind === 'link'
          ? c === null
            ? clearFormat(span.style, 'link')
            : setFormat(span.style, 'link', c)
          : allHave
            ? clearFormat(span.style, kind)
            : setFormat(span.style, kind, c);
      result.push(withStyle(span, style));
    } else {
      result.push(span);
    }
    offset = runEnd;
  }
  return normalizeSpans(result);
}

export function applyTextEdit(spans: readonly InlineSpan[], oldText: string, newText: string): InlineSpan[] {
  if (spans.length === 0) return [plainSpan(newText)];
  if (oldText === newText) return [...spans];

  const minLen = Math.min(oldText.length, newText.length);
  let prefix = 0;
  while (prefix < minLen && oldText[prefix] === newText[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]
  ) {
    suffix++;
  }

  const deleteStart = prefix;
  const deleteEnd = oldText.length - suffix;
  const inserted = newText.slice(prefix, newText.length - suffix);

  const result: InlineSpan[] = [];
  let offset = 0;
  let placed = false;

  for (const span of spans) {
    const runEnd = offset + spanCaretLength(span);

    if (runEnd <= deleteStart || offset >= deleteEnd) {
      if (deleteStart === deleteEnd && inserted.length > 0 && !placed) {
        if (runEnd === deleteStart) {
          result.push(span);
          result.push(plainSpan(inserted, span.style));
          placed = true;
        } else if (offset === deleteEnd) {
          // At document start the insertion takes the style of the span to its right.
          result.push(plainSpan(inserted, span.style));
          result.push(span);
          placed = true;
        } else {
          result.push(span);
        }
      } else {
        result.push(span);
      }
    } else if (isTextSpan(span)) {
      if (offset < deleteStart) {
        result.push(plainSpan(span.text.slice(0, deleteStart - offset), span.style));
      }
      if (!placed) {
        placed = true;
        if (inserted.length > 0) result.push(plainSpan(inserted, span.style));
      }
      if (runEnd > deleteEnd) {
        result.push(plainSpan(span.text.slice(deleteEnd - offset), span.style));
      }
    } else {
      if (!placed) {
        placed = true;
        if (inserted.length > 0) result.push(plainSpan(inserted, span.style));
      }
    }

    offset = runEnd;
  }

  if (!placed && inserted.length > 0) result.push(plainSpan(inserted));
  if (result.length === 0) result.push(plainSpan(''));

  return normalizeSpans(result);
}
