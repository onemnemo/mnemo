import { resolveRenderEngine } from '@/lib/engine';
import { getSettingValue } from '@/settings/store';

// Raised when editor CSS changes block heights, so rows measured under the old rules are never read.
const CONTENT_VISIBILITY_LAYOUT = 1;
// Blocks measured and drawn with contain: layout style and no content-visibility.
const WINDOWED_LAYOUT = 2;

const ENGINE_CODES = { chromium: 1, webkit: 2 } as const;

// One number for the engine and the layout rules that produced a height.
export function heightProfile(windowed = false): number {
  const layout = windowed ? WINDOWED_LAYOUT : CONTENT_VISIBILITY_LAYOUT;
  return ENGINE_CODES[resolveRenderEngine()] * 1000 + layout;
}

// Windowed notes need the cache on every engine. Without windowing only Chromium reads contain-intrinsic-size, so elsewhere the cache would measure for nothing.
export function heightCacheEnabled(windowed = false): boolean {
  if (windowed) return true;
  return getSettingValue('Notes.HeightCache', false) && resolveRenderEngine() === 'chromium';
}
