import type { EditorView } from 'prosemirror-view';

export interface CaptionReveal {
  visible(): boolean;
  toggle(): void;
  /** Shows the caption if it is hidden and puts the caret in it. Never removes it. */
  open(): void;
}

const byView = new WeakMap<EditorView, Map<string, CaptionReveal>>();

// Removal only drops this entry so a rebuilt view keeps its replacement.
export function registerCaptionReveal(view: EditorView, sid: string, reveal: CaptionReveal): () => void {
  if (sid.length === 0) return () => undefined;
  const map = byView.get(view) ?? new Map<string, CaptionReveal>();
  map.set(sid, reveal);
  byView.set(view, map);
  return () => {
    if (map.get(sid) === reveal) map.delete(sid);
  };
}

export function captionRevealFor(view: EditorView, sid: string): CaptionReveal | null {
  return byView.get(view)?.get(sid) ?? null;
}
