import { usePaletteStore } from '@/stores/palette';

/** Opens search showing only the pages with this tag. */
export function openTagSearch(tag: string): void {
  usePaletteStore.getState().openWithTag(tag);
}
