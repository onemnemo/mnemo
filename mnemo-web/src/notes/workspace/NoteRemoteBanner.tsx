import { useT } from '@/i18n/useT';

import type { RemoteState } from '../edit/useNoteLiveRefresh';

/** Tells the user the stored note moved on while the editor stayed as it was. */
export function NoteRemoteBanner({
  remote,
  onShowNewer,
  onCopyText,
  onRestore,
}: {
  remote: RemoteState;
  onShowNewer: () => void;
  onCopyText: () => void;
  onRestore: () => void;
}) {
  const t = useT();
  const nt = (key: string) => t('Notes', key);
  if (remote === 'none') return null;

  return (
    <div
      role="status"
      data-testid="note-remote-banner"
      data-remote={remote}
      className="flex shrink-0 items-center gap-3 border-b border-line bg-canvas-sunken px-4 py-1.5 text-[0.8125rem] text-ink-2"
    >
      <span>{nt(remote === 'newer' ? 'NoteNewerElsewhere' : 'NoteDeletedElsewhere')}</span>
      {remote === 'newer' ? <BannerButton label={nt('NoteShowNewer')} onClick={onShowNewer} /> : null}
      {remote === 'deleted' ? (
        <>
          <BannerButton label={nt('NoteRestoreFromTrash')} onClick={onRestore} />
          <BannerButton label={nt('NoteCopyText')} onClick={onCopyText} />
        </>
      ) : null}
    </div>
  );
}

function BannerButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md border border-line px-1.5 py-0.5 text-[10.5px] font-medium text-text-secondary hover:bg-[var(--widget-background-hover)] hover:text-text-primary"
    >
      {label}
    </button>
  );
}
