// Frozen since issued sids are persisted. Changing it breaks them.
export const sidAlphabet = '23456789abcdefghjkmnpqrstvwxyz';

export const blockSidLength = 5;

export const noteSidLength = 6;

// Length is a floor so longer future ids still pass.
export function isWellFormedSid(value: string | null | undefined, minLength: number): boolean {
  if (typeof value !== 'string' || value.length < minLength) return false;
  for (const char of value) {
    if (!sidAlphabet.includes(char)) return false;
  }
  return true;
}

export const isWellFormedBlockSid = (value: string | null | undefined): boolean =>
  isWellFormedSid(value, blockSidLength);

export const isWellFormedNoteSid = (value: string | null | undefined): boolean =>
  isWellFormedSid(value, noteSidLength);

export type RandomSource = (out: Uint8Array<ArrayBuffer>) => void;

const cryptoRandom: RandomSource = (out) => {
  crypto.getRandomValues(out);
};

// Bytes at or above this ceiling are discarded so % does not bias the first characters.
const unbiasedCeiling = Math.floor(256 / sidAlphabet.length) * sidAlphabet.length;

function randomSid(length: number, random: RandomSource): string {
  let out = '';
  const buffer = new Uint8Array(length);
  while (out.length < length) {
    random(buffer);
    for (const byte of buffer) {
      if (out.length === length) break;
      if (byte >= unbiasedCeiling) continue;
      out += sidAlphabet[byte % sidAlphabet.length];
    }
  }
  return out;
}

export function mintSid(
  taken: Pick<ReadonlySet<string>, 'has'>,
  length: number = blockSidLength,
  random: RandomSource = cryptoRandom,
): string {
  // Bounded so an exhausted set throws instead of looping forever.
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    const candidate = randomSid(length, random);
    if (!taken.has(candidate)) return candidate;
  }
  throw new Error(`could not mint a unique ${String(length)}-character sid in 1000 attempts`);
}
