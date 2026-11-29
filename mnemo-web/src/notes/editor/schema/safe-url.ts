const SAFE_SCHEMES: ReadonlySet<string> = new Set(['http', 'https', 'mailto', 'tel']);

const SCHEME = /^([a-z][a-z0-9+.-]*):/i;

// Browsers strip these before reading the scheme, so this must too.
function stripUrlNoise(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x20) out += value[i];
  }
  return out;
}

export function isSafeUrl(value: string): boolean {
  const stripped = stripUrlNoise(value);
  if (stripped === '') return false;
  const scheme = SCHEME.exec(stripped);
  return scheme === null || SAFE_SCHEMES.has(scheme[1].toLowerCase());
}
