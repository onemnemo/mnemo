import { applyFormat } from './format';
import { flattenForCaret, normalizeSpans, spanCaretLength } from './spans';
import { isTextSpan, type InlineSpan } from './types';

// Boundaries test one UTF-16 unit at a time to match .NET. A lookbehind would pair surrogates differently.
const urlBodyPattern = /(?:https?|mailto):[^\s<>[\]]+|www\.[^\s<>[\]]+/iy;
const liveLinkBodyPattern =
  /(?:https?|mailto|tel):[^\s<>[\]]+|www\.[^\s<>[\]]+|[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/iy;
const wordCharUnit = /[\p{L}\p{Mn}\p{Nd}\p{Pc}]/u;
const wwwPrefix = /^www\./i;
const emailAddress = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const bareHost = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+(?:[/?#][^\s]*)?$/i;
const trailingJunk = new Set(['.', ',', ';', ':', '!', '?', ')', ']', '"', "'", '”', '’']);

export interface AutoLinkMatch {
  readonly start: number;
  readonly end: number;
  readonly href: string;
}

// A rejected start consumes no characters so a URL right after it still matches.
function findCandidates(flat: string, pattern: RegExp): { start: number; raw: string }[] {
  const results: { start: number; raw: string }[] = [];
  let i = 0;
  while (i < flat.length) {
    const prevUnit = i > 0 ? flat[i - 1] : undefined;
    if (prevUnit === undefined || !wordCharUnit.test(prevUnit)) {
      pattern.lastIndex = i;
      const m = pattern.exec(flat);
      if (m && m.index === i) {
        results.push({ start: i, raw: m[0] });
        i += m[0].length;
        continue;
      }
    }
    i++;
  }
  return results;
}

function findUrlCandidates(flat: string): { start: number; raw: string }[] {
  return findCandidates(flat, urlBodyPattern);
}

export function normalizeUrl(raw: string): string {
  if (raw.trim().length === 0) return raw;
  const trimmed = raw.trim();
  return wwwPrefix.test(trimmed) ? `https://${trimmed}` : trimmed;
}

export function normalizeLinkTarget(raw: string): string {
  if (raw.trim().length === 0) return raw;
  const trimmed = raw.trim();
  if (emailAddress.test(trimmed)) return `mailto:${trimmed}`;
  return wwwPrefix.test(trimmed) || bareHost.test(trimmed) ? `https://${trimmed}` : trimmed;
}

function trimTrailingJunk(text: string): string {
  let len = text.length;
  while (len > 0 && trailingJunk.has(text[len - 1])) len--;
  return len === text.length ? text : text.slice(0, len);
}

export function findAutoLinks(text: string): AutoLinkMatch[] {
  const matches: AutoLinkMatch[] = [];
  for (const { start, raw } of findCandidates(text, liveLinkBodyPattern)) {
    const visible = trimTrailingJunk(raw);
    if (visible.length === 0) continue;
    matches.push({ start, end: start + visible.length, href: normalizeLinkTarget(visible) });
  }
  return matches;
}

export function linkTargetFromText(text: string): string | null {
  const value = text.trim();
  if (value.length === 0) return null;
  if (bareHost.test(value)) return normalizeLinkTarget(value);
  const matches = findAutoLinks(value);
  return matches.length === 1 && matches[0].start === 0 && matches[0].end === value.length
    ? matches[0].href
    : null;
}

function fullyLinkedWithUrl(spans: readonly InlineSpan[], start: number, end: number, url: string): boolean {
  let any = false;
  let pos = 0;
  for (const span of spans) {
    const runEnd = pos + spanCaretLength(span);
    const segStart = Math.max(start, pos);
    const segEnd = Math.min(end, runEnd);
    if (segStart < segEnd) {
      if (!isTextSpan(span) || span.style.linkUrl == null) return false;
      if (span.style.linkUrl.toLowerCase() !== url.toLowerCase()) return false;
      any = true;
    }
    pos = runEnd;
  }
  return any;
}

function canApplyLink(spans: readonly InlineSpan[], start: number, end: number, normalizedUrl: string): boolean {
  if (fullyLinkedWithUrl(spans, start, end, normalizedUrl)) return false;

  let pos = 0;
  for (const span of spans) {
    const runEnd = pos + spanCaretLength(span);
    const segStart = Math.max(start, pos);
    const segEnd = Math.min(end, runEnd);
    if (segStart < segEnd) {
      if (!isTextSpan(span)) return false;
      if (span.style.code) return false;
      if (span.style.suppressAutoLink) return false;
      if (span.style.linkUrl != null && span.style.linkUrl.toLowerCase() !== normalizedUrl.toLowerCase()) {
        return false;
      }
    }
    pos = runEnd;
  }
  return true;
}

export function applyAutoLink(spans: readonly InlineSpan[]): InlineSpan[] {
  if (spans.length === 0) return [];

  const flat = flattenForCaret(spans);
  if (flat.length === 0) return normalizeSpans(spans);

  const matches: { start: number; end: number; url: string }[] = [];
  for (const { start, raw } of findUrlCandidates(flat)) {
    const trimmed = trimTrailingJunk(raw);
    if (trimmed.length === 0) continue;
    const end = start + trimmed.length;
    const url = normalizeUrl(trimmed);
    if (!canApplyLink(spans, start, end, url)) continue;
    matches.push({ start, end, url });
  }

  if (matches.length === 0) return normalizeSpans(spans);

  matches.sort((a, b) => a.start - b.start);
  const filtered: typeof matches = [];
  let lastEnd = -1;
  for (const match of matches) {
    if (match.start < lastEnd) continue;
    filtered.push(match);
    lastEnd = match.end;
  }

  let result = normalizeSpans(spans);
  for (let i = filtered.length - 1; i >= 0; i--) {
    const { start, end, url } = filtered[i];
    result = applyFormat(result, start, end, 'link', url);
  }

  return normalizeSpans(result);
}
