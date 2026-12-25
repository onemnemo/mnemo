import 'katex/dist/katex.min.css';
import '../editor/marks/inline-marks.css';
import '../page/notes-editor.css';
import '../proofing/proofing.css';

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Selection } from 'prosemirror-state';

import { useTabScroll, type ScrollAnchors } from '@/app/tabs/scroll';
import { useT } from '@/i18n/useT';
import { PageBarSlot } from '@/components/shell/pagebar/page-bar-slots';
import { whenIdle } from '@/lib/idle';
import { useAfterPaint } from '@/lib/useAfterPaint';
import { FillingDatabaseContext, NoteEditableContext, NoteOverhangContext, NoteScrollerContext } from '@/lib/scroller-context';
import { cn } from '@/lib/utils';
import { formatRelative } from '@/lib/relative-date';
import type { NoteSummaryDto } from '@/api/types';

import { RowProperties } from '@/databases/row/RowProperties';
import { rowHintStyle } from '@/databases/row/row-hint';
import { useRowTitle } from '@/databases/use-row-title';

import { useEditNoteTags, useRenameNote, useUpdateNoteMetadata } from '../api';
import type { NoteMetadataPatch } from '../note-metadata';
import { hasCover } from './covers';
import { AddHeaderChrome } from './AddHeaderChrome';
import { COVER_BANNER_HEIGHT, CoverBanner } from './CoverBanner';
import { NoteIcon } from './NoteIcon';
import { NoteTags } from '@/notes/tags/NoteTags';
import { NoteTitle } from './NoteTitle';
import { overhangOf } from './overhang';
import { PasteProgressOverlay } from '../clipboard/PasteProgressOverlay';
import { windowingOf } from '../editor/windowing/live-plugin';
import { documentWordCount } from '../editor/projection/word-count';
import { useNoteEditor, type NoteEditorSource } from '../edit/useNoteEditor';
import { useSpellcheck } from '../edit/useSpellcheck';
import { useEquationAlign } from '../page/useEquationAlign';
import { useProofing } from '../proofing/useProofing';
import { useTitleProofing } from '../proofing/useTitleProofing';
import { useProofingPausedToast } from '../proofing/useProofingPausedToast';
import { LEAVE_TOP_EVENT } from '../selection/gap-cursor-plugin';
import { BlockGutter } from '../editor/chrome/BlockGutter';
import { CalloutIconPicker } from '../editor/chrome/CalloutIconPicker';
import { EditorContextMenu } from '../editor/chrome/EditorContextMenu';
import { FindReplaceOverlay } from '../find/FindReplaceOverlay';
import { BlockSelectionAnnouncer } from '../selection/BlockSelectionAnnouncer';
import { BlockSelectionOverlay } from '../selection/BlockSelectionOverlay';
import { SelectionBands } from '../selection/SelectionBands';
import { NoteRemoteBanner } from './NoteRemoteBanner';
import { PaneActions } from './PaneActions';
import { SaveStateIndicator } from './SaveStateIndicator';
import { NoteColumn } from './NoteColumn';
import { useWiderThan, type PageFill } from './page-fill';
import { useEditorMeasure } from './useEditorMeasure';
import { NoteIndex } from './NoteIndex';
import { NodeViewPortals } from '../editor/view/NodeViewPortal';

/** The caller keys this by note identity so switching notes remounts it. */
export function NoteSurface({
  onReload,
  note,
  fill,
  ...editor
}: NoteEditorSource & {
  onReload: () => void;
  note: NoteSummaryDto;
  /** How wide the page of a database is. Null on any other note because it keeps the note width. */
  fill: PageFill | null;
}) {
  const t = useT();
  const nt = (key: string, params?: Record<string, string | number>) => t('Notes', key, params);
  const { noteId, state, registry } = editor;
  const updateNote = useUpdateNoteMetadata();
  const renameNote = useRenameNote();
  const editTags = useEditNoteTags();
  const paneRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const coverHeadRef = useRef<HTMLDivElement>(null);
  const titleHeadRef = useRef<HTMLDivElement>(null);
  const headRefs = useMemo(() => [coverHeadRef, titleHeadRef], []);
  const scrollAnchors = useRef<ScrollAnchors | null>(null);
  useTabScroll(scrollRef, scrollAnchors);

  const databaseId = note.databaseId ?? null;
  const renameRow = useRowTitle(databaseId ?? '');

  const patch = (next: Pick<NoteMetadataPatch, 'emoji' | 'cover' | 'coverCrop'>) =>
    void updateNote.mutateAsync({ id: noteId, ...next });

  const [bannerWidth, setBannerWidth] = useState(0);
  const measureBandAspect = () => {
    const width = bannerWidth > 0 ? bannerWidth : (scrollRef.current?.clientWidth ?? 0);
    return width > 0 ? width / COVER_BANNER_HEIGHT : 0;
  };

  const titleRef = useRef<HTMLHeadingElement>(null);
  const { ref, view, portals, viewServices, saveState, autosave, save, subscribe, remote, deleted, showNewer, keepMine, copyText, restore } =
    useNoteEditor(editor, {
      scroller: () => scrollRef.current,
      // A rebuild removes the title field without a blur and a title being typed would be lost.
      fieldFocused: () => titleRef.current !== null && document.activeElement === titleRef.current,
    });

  // A windowed note stores its scroll position by block so heights that settle after the open do not move it.
  useEffect(() => {
    if (!view) return;
    scrollAnchors.current = {
      capture: () => windowingOf(view)?.actions?.captureAnchor() ?? null,
      locate: (anchor) => windowingOf(view)?.actions?.scrollTopFor(anchor) ?? null,
    };
    return () => {
      scrollAnchors.current = null;
    };
  }, [view]);

  // Pointer chrome can wait a frame. Find, proofing and the context menu take the view at once.
  const chromeView = useAfterPaint(view);

  useEffect(() => {
    if (!view) return;
    const toTitle = () => {
      const title = titleRef.current;
      if (!title) return;
      title.focus();
      const range = document.createRange();
      range.selectNodeContents(title);
      range.collapse(false);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
    view.dom.addEventListener(LEAVE_TOP_EVENT, toTitle);
    return () => view.dom.removeEventListener(LEAVE_TOP_EVENT, toTitle);
  }, [view]);

  const [wordCount, setWordCount] = useState(0);
  const refreshWordCount = useCallback(
    () => setWordCount(documentWordCount(view ? view.state.doc : state.doc, registry)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, registry],
  );
  useEffect(() => whenIdle(refreshWordCount, { fallbackMs: 0 }), [refreshWordCount]);

  const coverSet = hasCover(note.cover);
  const { measure, maxWidth } = useEditorMeasure();
  const overhang = useOverhang(scrollRef, measure, fill?.filled === true);
  const roomToFill = useWiderThan(scrollRef, maxWidth, fill !== null);
  // Takes the view because reading the session state drains a chunked mount.
  const proofing = useProofing({ view, registry, noteId });
  useProofingPausedToast(noteId, proofing.paused);
  const { spellCheck, lang } = useSpellcheck(proofing.language);
  const equationAlign = useEquationAlign();
  const titleProofing = useTitleProofing({
    noteId,
    title: note.title,
    active: proofing.active,
    languages: proofing.languages,
    onWordResolved: proofing.dropWord,
  });

  return (
    <div ref={paneRef} className="relative flex h-full min-h-0 flex-col">
      <PageBarSlot slot="meta">
        {deleted ? null : (
          <SaveStateIndicator state={saveState} autosave={autosave} onReload={onReload} onKeepMine={keepMine} onSave={save} />
        )}
        <span className="whitespace-nowrap text-[12.5px] tabular-nums text-ink-3">
          {nt('EditedFormat', { 0: formatRelative(note.modifiedAt, Date.now(), t) })}
        </span>
      </PageBarSlot>
      <PageBarSlot slot="actions">
        <PaneActions
          note={note}
          wordCount={wordCount}
          onMenuOpen={refreshWordCount}
          measureBandAspect={measureBandAspect}
          fill={roomToFill ? fill : null}
        />
      </PageBarSlot>
      <NoteRemoteBanner remote={remote} onShowNewer={showNewer} onCopyText={copyText} onRestore={restore} />
      <div ref={scrollRef} className="scroll-thin relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
        {/* Hovering the cover or anything from the title up shows the add icon and add cover buttons. */}
        <div ref={coverHeadRef} data-note-head>
          <CoverBanner token={note.cover} crop={note.coverCrop} onBandWidth={setBannerWidth} />
        </div>
        <NoteColumn filled={fill?.filled === true} overhang={overhang}>
          <div ref={titleHeadRef} data-note-head className={coverSet ? 'pt-0' : 'pt-10'}>
            {note.emoji ? (
              <div className={cn('relative z-10', coverSet ? '-mt-[46px]' : 'mt-2')}>
                <NoteIcon value={note.emoji} />
              </div>
            ) : null}
            <AddHeaderChrome
              headRefs={headRefs}
              cover={note.cover}
              coverCrop={note.coverCrop}
              icon={note.emoji}
              onCover={(next) => patch(next)}
              onIcon={(emoji) => patch({ emoji })}
              measureBandAspect={measureBandAspect}
            />
            <NoteTitle
              title={note.title}
              placeholder={nt('Untitled')}
              onCommit={(next) => (databaseId ? renameRow(noteId, note.title, next) : void renameNote.mutateAsync({ id: noteId, title: next }))}
              elementRef={titleRef}
              proofing={proofing.active ? titleProofing : null}
              onEnter={() => {
                if (!view) return;
                view.dispatch(view.state.tr.setSelection(Selection.atStart(view.state.doc)));
                view.focus();
              }}
            />
          </div>
          {databaseId ? (
            <div className="mt-3">
              <RowProperties databaseId={databaseId} noteId={noteId} editable={!deleted} />
            </div>
          ) : null}
          {/* The toolbar of a page's database sits close under the title. */}
          <div className={fill ? '-mt-2' : undefined}>
            <NoteTags
              tags={note.tags}
              onAdd={(tag) => void editTags.mutateAsync({ id: noteId, add: [tag] })}
              onRemove={(tag) => void editTags.mutateAsync({ id: noteId, remove: [tag] })}
            />
          </div>
          <div className={!fill ? 'mb-4' : note.tags.length > 0 ? 'mb-2' : undefined} />
          {/* Always rendered because ProseMirror mounts into this element. */}
          <EditorContextMenu view={view} registry={registry} services={viewServices} proofing={proofing.actions}>
            <div
              ref={ref}
              className="notes-doc inline-marks"
              data-row-hint={databaseId ? '' : undefined}
              style={databaseId ? rowHintStyle(t('NotesEditor', 'DatabaseRowEmptyPage')) : undefined}
              data-equation-align={equationAlign}
              lang={lang}
              spellCheck={spellCheck}
            />
          </EditorContextMenu>
        </NoteColumn>
      </div>
      {view ? (
        <>
          <CalloutIconPicker view={view} registry={registry} />
          <FindReplaceOverlay view={view} registry={registry} />
        </>
      ) : null}
      {chromeView ? (
        <>
          <NoteIndex view={chromeView} registry={registry} scrollRef={scrollRef} paneRef={paneRef} subscribe={subscribe} />
          <BlockSelectionOverlay view={chromeView} registry={registry} paneRef={paneRef} scrollRef={scrollRef} />
          <SelectionBands key={fill?.filled ? 'filled' : 'note'} view={chromeView} registry={registry} scrollRef={scrollRef} />
          <BlockSelectionAnnouncer view={chromeView} />
          <BlockGutter view={chromeView} registry={registry} scrollRef={scrollRef} />
        </>
      ) : null}
      <NoteScrollerContext value={scrollRef}>
        <NoteEditableContext value={!deleted}>
          <FillingDatabaseContext value={fill?.filled ? fill.databaseId : null}>
            <NoteOverhangContext value={overhang}>
              <NodeViewPortals registry={portals} />
            </NoteOverhangContext>
          </FillingDatabaseContext>
        </NoteEditableContext>
      </NoteScrollerContext>
      <PasteProgressOverlay />
    </div>
  );
}

/** How far a wide database may grow past the text, kept off the scrollbar. */
function useOverhang(scrollRef: RefObject<HTMLDivElement | null>, measure: number, filled: boolean): number {
  const [overhang, setOverhang] = useState(0);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return undefined;
    const read = () => setOverhang(overhangOf(scroller.clientWidth, measure, filled));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scrollRef, measure, filled]);
  return overhang;
}
