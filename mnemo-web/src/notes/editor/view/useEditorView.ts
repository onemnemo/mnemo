import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { EditorState } from 'prosemirror-state';
import type { EditorHandle } from '../../authority/handle';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { mountEditor } from './mount';

export interface UseEditorViewOptions {
  readonly key: string;
  readonly state: EditorState;
  readonly registry: BlockRegistry;
  readonly services?: Partial<EditorServices>;
  readonly editable?: boolean;
  readonly reserveHeights?: boolean;
}

export interface UseEditorViewResult {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly handle: EditorHandle | null;
}

export function useEditorView(options: UseEditorViewOptions): UseEditorViewResult {
  const ref = useRef<HTMLDivElement | null>(null);
  const [handle, setHandle] = useState<EditorHandle | null>(null);

  // Read at effect time so only a key change remounts the view.
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const { state, registry, services, editable, reserveHeights } = latest.current;
    const mounted = mountEditor({ mount: element, state, registry, services, editable, reserveHeights });
    setHandle(mounted.handle);

    return () => {
      mounted.destroy();
      setHandle(null);
    };
  }, [options.key]);

  return { ref, handle };
}
