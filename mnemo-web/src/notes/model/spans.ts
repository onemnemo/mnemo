import {
  defaultTextStyle,
  equationAtomChar,
  fractionAtomChar,
  isAtomSpan,
  type InlineSpan,
  type TextSpan,
  type TextStyle,
} from './types';

const styleKeys = Object.keys(defaultTextStyle) as (keyof TextStyle)[];

export function stylesEqual(a: TextStyle, b: TextStyle): boolean {
  return styleKeys.every((k) => a[k] === b[k]);
}

export function plainSpan(text: string, style: TextStyle = defaultTextStyle): TextSpan {
  return { kind: 'text', text, style };
}

export function normalizeSpans(spans: readonly InlineSpan[]): InlineSpan[] {
  if (spans.length === 0) return [plainSpan('')];

  const result: InlineSpan[] = [];
  let current = spans[0];

  const flush = (span: InlineSpan) => {
    if (span.kind !== 'text' || span.text.length > 0) result.push(span);
  };

  for (let i = 1; i < spans.length; i++) {
    const next = spans[i];
    if (current.kind === 'text' && next.kind === 'text' && stylesEqual(current.style, next.style)) {
      current = { ...current, text: current.text + next.text };
    } else {
      flush(current);
      current = next;
    }
  }
  flush(current);

  return result.length > 0 ? result : [plainSpan('')];
}

export function flattenDisplay(spans: readonly InlineSpan[]): string {
  let out = '';
  for (const span of spans) {
    if (span.kind === 'text') out += span.text;
    else if (span.kind === 'equation') out += span.latex;
    else out += `${span.numerator}/${span.denominator}`;
  }
  return out;
}

// Every atom is one placeholder character so string offsets map onto caret positions.
export function flattenForCaret(spans: readonly InlineSpan[]): string {
  let out = '';
  for (const span of spans) {
    if (span.kind === 'text') out += span.text;
    else if (span.kind === 'equation') out += equationAtomChar;
    else out += fractionAtomChar;
  }
  return out;
}

export function caretLength(spans: readonly InlineSpan[]): number {
  let total = 0;
  for (const span of spans) total += spanCaretLength(span);
  return total;
}

export function spanCaretLength(span: InlineSpan): number {
  return isAtomSpan(span) ? 1 : span.text.length;
}
