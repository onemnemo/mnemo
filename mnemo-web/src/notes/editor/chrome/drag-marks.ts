/**
 * What a block drag marks on the page: the source being carried, and the lane about to receive it.
 *
 * Decorations rather than classes written onto the block's element, because the editor rebuilds a
 * block's element whenever it redraws it, which can happen mid-drag, and a class on the old element
 * is lost with it. View only: nothing here touches the document, so it never dirties the note.
 */

import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

export interface DragMarks {
  /** Document ranges of the blocks being carried, each a whole node. */
  readonly source: readonly { readonly from: number; readonly to: number }[];
  /** Position before the column cell that would receive the block, or null. */
  readonly lane: number | null;
}

const dragMarksKey = new PluginKey<DragMarks | null>('notes-drag-marks');

function decorate(state: EditorState): DecorationSet | null {
  const marks = dragMarksKey.getState(state);
  if (!marks) return null;
  const decorations = marks.source.map((range) =>
    Decoration.node(range.from, range.to, { class: 'notes-drag-source' }),
  );
  const lane = marks.lane === null ? null : state.doc.nodeAt(marks.lane);
  if (marks.lane !== null && lane) {
    decorations.push(Decoration.node(marks.lane, marks.lane + lane.nodeSize, { class: 'notes-drop-lane' }));
  }
  return DecorationSet.create(state.doc, decorations);
}

export function dragMarksPlugin(): Plugin<DragMarks | null> {
  return new Plugin<DragMarks | null>({
    key: dragMarksKey,
    state: {
      init: () => null,
      apply(tr, old) {
        const meta = tr.getMeta(dragMarksKey) as DragMarks | null | undefined;
        if (meta !== undefined) return meta;
        // Positions are only good for the document they were read from.
        return tr.docChanged ? null : old;
      },
    },
    props: { decorations: decorate },
  });
}

/** Mark the drag on the page, or pass null to take every mark off. */
export function setDragMarks(view: EditorView, marks: DragMarks | null): void {
  if (view.isDestroyed) return;
  view.dispatch(view.state.tr.setMeta(dragMarksKey, marks));
}
