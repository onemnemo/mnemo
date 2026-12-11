import type { Plugin } from 'prosemirror-state';
import type { BlockRegistry } from '../registry/build';
import { heightEstimator, NOTE_CONTENT_WIDTH } from '../view/reserved-height';
import { initialRange } from './controller';
import { WindowingContext } from './context';
import { documentEdgeKeymap } from './edge-keys';
import { windowingPlugin } from './live-plugin';
import { shellRunsPlugin } from './shell-runs';

export function createWindowingContext(registry: BlockRegistry): WindowingContext {
  return new WindowingContext(heightEstimator(registry, NOTE_CONTENT_WIDTH));
}

// Placed before the editor keymaps so the document edge keys are handled before the native motion.
export function windowingPlugins(ctx: WindowingContext): Plugin[] {
  const height = typeof window === 'undefined' ? 900 : window.innerHeight;
  return [windowingPlugin(ctx, initialRange(height)), shellRunsPlugin(ctx), documentEdgeKeymap()];
}
