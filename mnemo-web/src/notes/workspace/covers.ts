/** Stored as an opaque token so the palette can change without rewriting notes. */
import { isCustomCover } from './cover-upload';

export interface NoteCover {
  readonly token: string;
  readonly css: string;
  readonly labelKey: string;
}

export const NOTE_COVERS: readonly NoteCover[] = [
  { token: 'sunset', css: 'linear-gradient(120deg, oklch(0.72 0.14 28) 0%, oklch(0.6 0.16 350) 55%, oklch(0.55 0.15 275) 100%)', labelKey: 'CoverSunset' },
  { token: 'dawn', css: 'linear-gradient(120deg, oklch(0.82 0.11 70) 0%, oklch(0.68 0.14 30) 100%)', labelKey: 'CoverDawn' },
  { token: 'meadow', css: 'linear-gradient(120deg, oklch(0.75 0.12 145) 0%, oklch(0.62 0.13 190) 100%)', labelKey: 'CoverMeadow' },
  { token: 'ocean', css: 'linear-gradient(120deg, oklch(0.72 0.12 230) 0%, oklch(0.55 0.14 275) 100%)', labelKey: 'CoverOcean' },
  { token: 'berry', css: 'linear-gradient(120deg, oklch(0.7 0.15 350) 0%, oklch(0.58 0.15 315) 100%)', labelKey: 'CoverBerry' },
  { token: 'slate', css: 'linear-gradient(120deg, oklch(0.62 0.03 250) 0%, oklch(0.45 0.02 260) 100%)', labelKey: 'CoverSlate' },
];

export function coverCss(token: string | null | undefined): string | null {
  if (!token) return null;
  return NOTE_COVERS.find((cover) => cover.token === token)?.css ?? null;
}

/** The gradient resolver handles only presets so it cannot answer this. */
export function hasCover(token: string | null | undefined): boolean {
  return coverCss(token) !== null || isCustomCover(token);
}
