const DIGIT_WORDS: readonly string[] = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
];

const WORD_OF_DIGIT = new Map(DIGIT_WORDS.map((word, digit) => [String(digit), word]));
const DIGIT_OF_WORD = new Map(DIGIT_WORDS.map((word, digit) => [word, String(digit)]));

export function normalizeSearchText(text: string): string {
  if (text.trim().length === 0) return '';
  const decomposed = text.normalize('NFD').replace(/\p{Mn}/gu, '');
  let out = '';
  let lastWasSpace = false;
  for (const ch of decomposed) {
    if (/\p{L}|\p{N}/u.test(ch)) {
      out += ch.toLowerCase();
      lastWasSpace = false;
    } else if (!lastWasSpace) {
      out += ' ';
      lastWasSpace = true;
    }
  }
  return out.trim();
}

function numericAliases(normalized: string): string[] {
  if (normalized.length === 0) return [];
  const parts = normalized.split(' ');
  const words: string[] = [];
  const digits: string[] = [];
  let replaced = false;

  for (const part of parts) {
    const word = WORD_OF_DIGIT.get(part);
    const digit = DIGIT_OF_WORD.get(part);
    if (word !== undefined) {
      words.push(word);
      digits.push(part);
      replaced = true;
    } else if (digit !== undefined) {
      words.push(part);
      digits.push(digit);
      replaced = true;
    } else {
      words.push(part);
      digits.push(part);
    }
  }

  return replaced ? [words.join(' '), digits.join(' ')] : [];
}

export function searchCandidates(sources: readonly (string | undefined)[]): readonly string[] {
  const out = new Set<string>();
  for (const source of sources) {
    if (source === undefined) continue;
    const normalized = normalizeSearchText(source);
    if (normalized.length > 0) out.add(normalized);
    for (const alias of numericAliases(normalized)) out.add(alias);
  }
  return [...out];
}

export function matchesQuery(candidates: readonly string[], query: string): boolean {
  const normalized = normalizeSearchText(query);
  if (normalized.length === 0) return true;
  const wanted = [normalized, ...numericAliases(normalized)];
  return candidates.some((candidate) => wanted.some((term) => candidate.includes(term)));
}
