import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

import { AppIcon } from '@/components/icon/AppIcon';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n/useT';
import { Z_LAYERS } from '@/lib/z-layers';
import { pasteProgressSnapshot, subscribePasteProgress } from './paste-progress';

// Portalled to the body so ProseMirror's MutationObserver never sees it.
export function PasteProgressOverlay() {
  const t = useT();
  const snapshot = useSyncExternalStore(
    subscribePasteProgress,
    pasteProgressSnapshot,
    pasteProgressSnapshot,
  );

  const onCancel = snapshot.onCancel;
  useEffect(() => {
    if (!onCancel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  if (!snapshot.active) return null;

  // The paste keys live under the Keybinds namespace.
  const nt = (key: string, params?: Record<string, string | number>) => t('Keybinds', key, params);
  const label =
    snapshot.total > 1
      ? nt('editor.clipboard.pasteStagingImages', { 0: snapshot.done, 1: snapshot.total })
      : nt('editor.clipboard.pasteStagingImage');

  return createPortal(
    <div
      className="animate-scrim-in fixed inset-0 grid place-items-center bg-scrim"
      style={{ zIndex: Z_LAYERS.progress }}
      role="status"
      aria-live="polite"
    >
      <div className="animate-dialog-in flex min-w-[260px] flex-col gap-3 rounded-dialog bg-surface-float px-5 py-4 shadow-pop">
        <div className="flex items-center gap-2.5 text-[14px] text-ink">
          <AppIcon name="loader-circle" size={16} className="shrink-0 animate-spin text-ink-3" />
          {label}
        </div>
        {onCancel ? (
          <Button variant="ghost" size="sm" className="self-end" onClick={() => onCancel()}>
            {nt('editor.clipboard.pasteCancel')}
          </Button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
