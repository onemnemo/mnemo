export interface SwatchCell {
  readonly token: string | null;
  readonly cssVar: string | null;
  readonly labelKey?: string;
}

export const TEXT_SWATCHES: readonly SwatchCell[] = [
  { token: null, cssVar: null, labelKey: 'ColorDefault' },
  { token: 'swatch5', cssVar: '--text-color-swatch-5' },
  { token: 'swatch8', cssVar: '--text-color-swatch-8' },
  { token: 'swatch3', cssVar: '--text-color-swatch-3' },
  { token: 'swatch6', cssVar: '--text-color-swatch-6' },
  { token: 'swatch2', cssVar: '--text-color-swatch-2' },
];

export const BACKGROUND_SWATCHES: readonly SwatchCell[] = [
  { token: null, cssVar: null, labelKey: 'ColorNone' },
  { token: 'swatch7', cssVar: '--color-swatch-7' },
  { token: 'swatch9', cssVar: '--color-swatch-9' },
  { token: 'swatch6', cssVar: '--color-swatch-6' },
  { token: 'swatch5', cssVar: '--color-swatch-5' },
  { token: 'swatch1', cssVar: '--color-swatch-1' },
];
