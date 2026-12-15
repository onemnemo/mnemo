import { useState } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { useT } from '@/i18n/useT';
import { cn } from '@/lib/utils';

import type { SaveState } from '../authority/authority';
import { describeSaveState } from './save-state-view';

export function SaveStateIndicator({
  state,
  autosave,
  onReload,
  onKeepMine,
  onSave,
}: {
  state: SaveState;
  autosave: boolean;
  onReload: () => void;
  onKeepMine: () => void;
  onSave: () => void;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  // Reloading drops the text on screen and needs confirmation first.
  const [confirming, setConfirming] = useState(false);
  const view = describeSaveState(state, { autosave });
  if (!view) return null;

  const toneClass =
    view.tone === 'danger'
      ? 'text-destructive'
      : view.tone === 'warning'
        ? 'text-[var(--toast-accent-warning)]'
        : 'text-text-faded';

  return (
    <span
      className="flex items-center gap-1.5"
      data-testid="save-state"
      data-save-state={state}
      title={view.descriptionKey ? nt(view.descriptionKey) : undefined}
    >
      {view.tone === 'danger' ? (
        <AppIcon name="common/triangle-alert" size={12} className={cn('shrink-0', toneClass)} />
      ) : null}
      <span className={cn('whitespace-nowrap text-right font-mono text-[10.5px]', toneClass)}>
        {nt(view.labelKey)}
      </span>
      {view.showRetrySave ? <ChromeButton label={nt('Retry')} onClick={onSave} /> : null}
      {view.showKeepMine ? <ChromeButton label={nt('SaveStateKeepMine')} onClick={onKeepMine} /> : null}
      {view.showReload && !confirming ? (
        <ChromeButton label={nt('SaveStateReload')} onClick={() => setConfirming(true)} />
      ) : null}
      {view.showReload && confirming ? (
        <>
          <span className="whitespace-nowrap text-[10.5px] text-text-faded">{nt('SaveStateReloadConfirm')}</span>
          <ChromeButton label={nt('SaveStateReloadDiscard')} onClick={onReload} />
          <ChromeButton label={nt('SaveStateReloadCancel')} onClick={() => setConfirming(false)} />
        </>
      ) : null}
    </span>
  );
}

function ChromeButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded border border-line px-1.5 py-0.5 text-[10.5px] font-medium text-text-secondary hover:bg-[var(--widget-background-hover)] hover:text-text-primary"
    >
      {label}
    </button>
  );
}
