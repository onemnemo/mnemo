export interface Tint {
  readonly id: string;
  readonly labelKey: string;
  readonly hue: string;
  readonly chroma: number;
}

export const NO_TINT = 'none';

export const tableTints: readonly Tint[] = Object.freeze([
  { id: NO_TINT, labelKey: 'TableTintNone', hue: '', chroma: 0 },
  { id: 'grey', labelKey: 'TableTintGrey', hue: 'var(--neutral-hue)', chroma: 0.2 },
  { id: 'red', labelKey: 'TableTintRed', hue: '22', chroma: 1 },
  { id: 'amber', labelKey: 'TableTintAmber', hue: '80', chroma: 1 },
  { id: 'green', labelKey: 'TableTintGreen', hue: '148', chroma: 1 },
  { id: 'teal', labelKey: 'TableTintTeal', hue: '182', chroma: 1 },
  { id: 'blue', labelKey: 'TableTintBlue', hue: '258', chroma: 1 },
  { id: 'violet', labelKey: 'TableTintViolet', hue: '300', chroma: 1 },
  { id: 'pink', labelKey: 'TableTintPink', hue: '345', chroma: 1 },
]);

export function tintFill(id: string | undefined): string | null {
  const tint = tableTints.find((candidate) => candidate.id === id);
  if (!tint || tint.id === NO_TINT) return null;
  return `oklch(var(--cell-l) calc(var(--cell-c) * ${tint.chroma}) ${tint.hue})`;
}
