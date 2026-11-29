// Opening the editor is the NodeView's job so this only records the atom on the transaction.

import type { Command } from 'prosemirror-state';
import { asOwnUndoStep } from '../history';
import { atomProjector } from '../blocks/shared';
import { inlineModules } from '../schema/inlines';
import { normalizeEquationLatex } from '../../model/format';
import { openEditorOnInsert } from './open-on-insert';

const projectAtom = atomProjector(inlineModules);

export function insertEquation(latex = ''): Command {
  return (state, dispatch) => {
    const type = state.schema.nodes.equationSpan;
    if (!type) return false;

    const { $from } = state.selection;

    // Source lines admit an atom only so existing wire data survives.
    if ($from.parent.type.spec.code) return false;

    const index = $from.index();
    if (!$from.parent.canReplaceWith(index, index, type)) return false;

    if (dispatch) {
      const { from, to } = state.selection;
      const source = latex || normalizeEquationLatex(state.doc.textBetween(from, to, undefined, projectAtom));
      let tr = state.tr.replaceRangeWith(from, to, type.create({ latex: source }));
      const at = tr.mapping.map(from, -1);
      if (tr.doc.nodeAt(at)?.type === type) tr = openEditorOnInsert(tr, at);
      // The insert is its own undo step so one undo removes the equation and nothing typed before it.
      dispatch(asOwnUndoStep(tr.scrollIntoView()));
    }
    return true;
  };
}
