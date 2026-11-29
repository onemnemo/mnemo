import { Plugin } from 'prosemirror-state';
import type { BlockRegistry, InputTriggerEntry } from '../registry/build';
import type { InputTriggerContribution } from '../registry/types';
import { asOwnUndoStep } from '../history';

type InputTrigger = InputTriggerEntry | InputTriggerContribution;

export function inputTriggerPlugin(
  registry: BlockRegistry,
  editorTriggers: readonly InputTriggerContribution[] = [],
): Plugin {
  const triggers: readonly InputTrigger[] = [...registry.inputTriggers, ...editorTriggers];

  return new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        if (triggers.length === 0) return false;
        // Skip during IME composition since converting the block would rewrite positions the input method writes to.
        if (view.composing) return false;
        if (from !== to) return false;

        const { state } = view;
        const { $from } = state.selection;
        if (!$from.parent.isTextblock || $from.depth < 1) return false;

        const blockName = $from.node($from.depth - 1).type.name;
        const textBefore = $from.parent.textBetween(0, $from.parentOffset);
        // An inline atom takes a position but no text so the offset is not always a text length.
        if (textBefore.length !== $from.parentOffset) return false;
        const matchText = textBefore + text;

        const candidates: { readonly trigger: InputTrigger; readonly match: RegExpExecArray }[] = [];
        for (const trigger of triggers) {
          if ('nodeName' in trigger && trigger.nodeName !== blockName) continue;
          const match = trigger.match.exec(matchText);
          if (match) candidates.push({ trigger, match });
        }
        if (candidates.length === 0) return false;

        // Insert the typed character first so one undo restores the literal text.
        view.dispatch(state.tr.insertText(text, from, to).scrollIntoView());

        const caret = from + text.length;
        for (const { trigger, match } of candidates) {
          const tr = trigger.handler(view.state, match, caret, caret);
          if (tr) {
            view.dispatch(asOwnUndoStep(tr.scrollIntoView()));
            return true;
          }
        }
        // Every candidate declined. The typed character is already in.
        return true;
      },
    },
  });
}
