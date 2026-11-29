import { useEffect, useRef, useState } from 'react';
import type { EditorView } from 'prosemirror-view';

import { useT } from '@/i18n/useT';

import { subscribeBlockSelection } from './block-selection-plugin';

export function BlockSelectionAnnouncer({ view }: { view: EditorView }) {
  const t = useT();
  const [message, setMessage] = useState('');
  const prevCount = useRef(0);

  useEffect(() => {
    const announce = (text: string) =>
      // A trailing space makes a repeated message speak again.
      setMessage((prev) => (prev === text ? `${text} ` : text));

    return subscribeBlockSelection(view, (state) => {
      const count = state.selected.size;
      if (count === prevCount.current) return;
      if (count > 0) announce(count === 1 ? t('NotesEditor', 'BlockSelected') : t('NotesEditor', 'BlocksSelectedFormat', { 0: count }));
      else if (prevCount.current > 0) announce('Selection cleared');
      prevCount.current = count;
    });
  }, [view, t]);

  return (
    <div aria-live="polite" role="status" className="sr-only">
      {message}
    </div>
  );
}
