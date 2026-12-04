import { resolveRenderEngine } from '@/lib/engine';
import { getSettingValue } from '@/settings/store';

// Raised when editor CSS changes block heights, so rows measured under the old rules are never read.
const LAYOUT_VERSION = 1;

const ENGINE_CODES = { chromium: 1, webkit: 2 } as const;

// One number for the engine and the layout rules that produced a height.
export function heightProfile(): number {
  return ENGINE_CODES[resolveRenderEngine()] * 1000 + LAYOUT_VERSION;
}

// Only Chromium reads contain-intrinsic-size, so elsewhere the cache would measure for nothing.
export function heightCacheEnabled(): boolean {
  return getSettingValue('Notes.HeightCache', false) && resolveRenderEngine() === 'chromium';
}
