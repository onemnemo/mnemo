import { useEffect, useRef, useState } from 'react';
import type { EditorView } from 'prosemirror-view';

import { EmojiPickerPopover, type EmojiPickerAnchor } from '@/components/emoji/EmojiPickerPopover';
import { useT } from '@/i18n/useT';

import type { BlockRegistry } from '../registry/build';
import { locateBlock } from './block-commands';
import { isCalloutNode, setCalloutEmoji } from './callout-icon';
import { useCalloutIcon } from './callout-icon-request';

export function CalloutIconPicker({ view, registry }: { view: EditorView; registry: BlockRegistry }) {
  const t = useT();
  const request = useCalloutIcon((state) => state.request);
  const close = useCalloutIcon((state) => state.close);

  const [open, setOpen] = useState(false);
  const [emoji, setEmoji] = useState<string | null>(null);

  // The object stays stable since a new one makes the positioner re-measure.
  const anchored = useRef<HTMLElement | null>(null);
  const anchor = useRef<EmojiPickerAnchor>({
    get contextElement() {
      return anchored.current ?? undefined;
    },
    getBoundingClientRect: () => anchored.current?.getBoundingClientRect() ?? new DOMRect(),
  });

  useEffect(() => {
    if (!request) {
      setOpen(false);
      anchored.current = null;
      return;
    }
    // Re-located against the live document since the request may be stale.
    const located = locateBlock(view.state, registry, request.pos, request.sid);
    if (!located || !isCalloutNode(located.node)) {
      close();
      return;
    }
    const dom = view.nodeDOM(located.pos);
    const block = dom instanceof HTMLElement ? dom : null;
    const glyph = block?.querySelector('.notes-callout-glyph');
    anchored.current = glyph instanceof HTMLElement && !glyph.hidden ? glyph : block;
    setEmoji(String(located.node.attrs.emoji ?? '') || null);

    // Opens on a timer rather than a frame since frames stop while the window is hidden.
    const timer = setTimeout(() => setOpen(true), 0);
    return () => clearTimeout(timer);
  }, [request, view, registry, close]);

  return (
    <EmojiPickerPopover
      value={emoji}
      label={t('NotesEditor', 'CalloutIcon')}
      anchor={anchor}
      open={open && request !== null}
      onOpenChange={(next) => {
        if (next) return;
        setOpen(false);
        close();
      }}
      // There is no trigger to return focus to. Focus goes back to the editor instead.
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        view.focus();
      }}
      onChange={(next) => {
        if (request) setCalloutEmoji(view, registry, request, next ?? '');
      }}
    />
  );
}
