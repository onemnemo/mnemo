const PRECOMPOSED: ReadonlyMap<string, string> = new Map([
  ['1/2', '½'],
  ['1/3', '⅓'],
  ['2/3', '⅔'],
  ['1/4', '¼'],
  ['3/4', '¾'],
  ['1/8', '⅛'],
  ['3/8', '⅜'],
  ['5/8', '⅝'],
  ['7/8', '⅞'],
]);

const SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];
const SUBSCRIPT_DIGITS = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];

const FRACTION_SLASH = '\u2044';

const FRACTION_QUERY = /^(\d+)\/(\d+)$/u;

export interface Fraction {
  readonly numerator: number;
  readonly denominator: number;
}

export function parseFraction(query: string): Fraction | null {
  const match = FRACTION_QUERY.exec(query);
  if (!match) return null;
  const numerator = Number(match[1]);
  const denominator = Number(match[2]);
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || denominator === 0) {
    return null;
  }
  return { numerator, denominator };
}

function digits(value: number, alphabet: readonly string[]): string {
  return Array.from(String(value), (digit) => alphabet[Number(digit)] ?? '').join('');
}

export function renderFraction({ numerator, denominator }: Fraction): string {
  const precomposed = PRECOMPOSED.get(`${String(numerator)}/${String(denominator)}`);
  if (precomposed) return precomposed;
  return `${digits(numerator, SUPERSCRIPT_DIGITS)}${FRACTION_SLASH}${digits(denominator, SUBSCRIPT_DIGITS)}`;
}
