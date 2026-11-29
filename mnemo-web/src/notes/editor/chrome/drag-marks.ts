// Decorations since the editor may redraw a block mid-drag and lose a class on its old element.

import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';

export interface DragMarks {
  readonly source: readonly { readonly from: number; readonly to: number }[];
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
        // Positions only hold for the document they were read from.
        return tr.docChanged ? null : old;
      },
    },
    props: { decorations: decorate },
  });
}

export function setDragMarks(view: EditorView, marks: DragMarks | null): void {
  if (view.isDestroyed) return;
  view.dispatch(view.state.tr.setMeta(dragMarksKey, marks));
}
