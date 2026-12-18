import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

import { AppIcon } from '@/components/icon/AppIcon';
import { FOCUS } from '@/components/ui/interaction';
import { HINT_CLASS, ICON_CLASS, ITEM_CLASS, SEPARATOR_CLASS } from '@/components/ui/menu-styles';
import { tPlural } from '@/i18n/plural';
import { useT } from '@/i18n/useT';
import { isComposingKey } from '@/lib/composing';
import { cn } from '@/lib/utils';
import { toast } from '@/stores/toast';

import { GREY_HUE, pickedHue, setTagColour, TAG_SWATCHES, useTagColours } from './tag-colours';
import { normalizeTag } from './tag-model';
import { useTagEverywhere } from './tag-actions';
import { openTagSearch } from './tag-search';

function Row({
  icon,
  danger,
  hint,
  onClick,
  children,
}: {
  icon: string;
  danger?: boolean;
  hint?: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-editor-row=""
      onClick={onClick}
      className={cn(
        ITEM_CLASS,
        'w-full text-left',
        danger
          ? 'text-danger-ink hover:bg-danger-wash focus-visible:bg-danger-wash'
          : 'text-ink-2 hover:bg-frame-hover hover:text-ink focus-visible:bg-frame-hover focus-visible:text-ink',
      )}
    >
      <AppIcon name={icon} size={15} className={danger ? undefined : ICON_CLASS} />
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {hint ? <span className={HINT_CLASS}>{hint}</span> : null}
    </button>
  );
}

/** Up and down move between the rows, as they do in a menu. */
function walkRows(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-editor-row]'));
  if (rows.length === 0) return;
  event.preventDefault();
  const at = rows.indexOf(document.activeElement as HTMLElement);
  const step = event.key === 'ArrowDown' ? 1 : -1;
  rows[at === -1 ? (step === 1 ? 0 : rows.length - 1) : (at + step + rows.length) % rows.length].focus();
}

/**
 * Where focus goes when the editor closes. A name means that tag. Null means the add button. Undefined means the
 * tag it opened on.
 */
export type EditorFocus = string | null | undefined;

/**
 * The body of a tag's editor. A typed name is saved when the editor closes unless it was closed with Escape.
 * Actions that need the new name save it first.
 */
export function TagEditor({
  tag,
  onPage,
  onRemoveFromPage,
  onDone,
  onEscape,
  onChanged,
}: {
  tag: string;
  onPage: boolean;
  onRemoveFromPage: () => void;
  onDone: (focus?: EditorFocus) => void;
  /** Escape goes back instead of closing the whole panel. */
  onEscape?: () => void;
  /** Called once the tag is renamed everywhere, or deleted everywhere with null. */
  onChanged?: (from: string, to: string | null) => void;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const colours = useTagColours();
  const picked = pickedHue(tag, colours);
  const everywhere = useTagEverywhere();
  const pages = everywhere.pagesWith(tag).length;
  const draft = useRef(tag);
  const settled = useRef(false);
  const renameRef = useRef(everywhere.rename);
  renameRef.current = everywhere.rename;

  const pendingName = () => {
    const next = normalizeTag(draft.current);
    return next && next !== tag ? next : null;
  };

  /** Saves a typed name now, once. Returns the tag's name afterwards. */
  const settle = async (): Promise<string> => {
    const next = pendingName();
    // With nothing typed the save stays available. A StrictMode remount would otherwise use up the one save.
    if (settled.current || !next) return tag;
    settled.current = true;
    if (!(await renameRef.current(tag, next))) return tag;
    onChanged?.(tag, next);
    return next;
  };
  const settleRef = useRef(settle);
  settleRef.current = settle;

  // Leaving the editor any other way saves the name too. Escape has marked it settled by then.
  useEffect(
    () => () => {
      if (!settled.current) void settleRef.current();
    },
    [],
  );

  // Radix closes on Escape from its own listener on the document. This listener on the window runs first.
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || isComposingKey(event)) return;
      settled.current = true;
      if (onEscape) {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onEscape]);

  const deleteEverywhere = async () => {
    settled.current = true;
    onDone(null);
    const places = await everywhere.remove(tag);
    if (!places) return;
    onChanged?.(tag, null);
    toast.action(tPlural(t, 'Notes', 'TagDeleted', places.length, { tag }), {
      primary: { label: t('Common', 'Undo'), onClick: () => void everywhere.restore(places), dismissAfter: true },
    });
  };

  return (
    <div className="flex w-[232px] flex-col" onKeyDown={walkRows}>
      <input
        autoFocus
        defaultValue={tag}
        aria-label={nt('TagName')}
        spellCheck={false}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          draft.current = event.currentTarget.value;
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter' && !isComposingKey(event)) {
            event.preventDefault();
            const next = pendingName();
            void settle();
            onDone(next ?? undefined);
          }
        }}
        className="h-8 w-full rounded-md bg-transparent px-2.5 text-[13.5px] text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-none transition-shadow focus:shadow-[inset_0_0_0_1.5px_var(--accent),0_0_0_3px_var(--accent-wash)]"
      />

      <div role="radiogroup" aria-label={nt('TagColour')} className="flex items-center gap-1.5 px-1 pb-1 pt-2.5">
        {TAG_SWATCHES.map(({ hue, nameKey }) => {
          const checked = picked === hue;
          return (
            <button
              key={hue}
              type="button"
              role="radio"
              aria-checked={checked}
              aria-label={nt(nameKey)}
              title={nt(nameKey)}
              // A rename still to come carries this colour over to the new name.
              onClick={() => setTagColour(tag, checked ? null : hue)}
              data-grey={hue === GREY_HUE || undefined}
              style={{ '--tag-hue': hue } as CSSProperties}
              className={cn(
                'tag-swatch grid size-[18px] place-items-center rounded-[5px] text-canvas transition-transform duration-[var(--duration-fast)] hover:scale-110',
                FOCUS,
              )}
            >
              {checked ? <AppIcon name="check" size={12} strokeWidth={3} /> : null}
            </button>
          );
        })}
      </div>

      <div className={SEPARATOR_CLASS} />
      <Row
        icon="search"
        onClick={() => {
          const next = pendingName();
          const name = settle();
          onDone(next ?? undefined);
          void name.then(openTagSearch);
        }}
      >
        {tPlural(t, 'Notes', 'TagViewPages', pages)}
      </Row>
      {onPage ? (
        <Row
          icon="common/x"
          onClick={() => {
            settled.current = true;
            onRemoveFromPage();
            onDone();
          }}
        >
          {nt('TagRemove')}
        </Row>
      ) : null}
      <div className={SEPARATOR_CLASS} />
      <Row icon="trash-2" danger onClick={() => void deleteEverywhere()}>
        {nt('TagDeleteEverywhere')}
      </Row>
    </div>
  );
}
