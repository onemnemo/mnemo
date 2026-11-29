import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { isHistoryRestore } from '../history';
import { changedRanges } from './invariants';

// Compares char codes since lint flags a regex range over control characters.
function isDisallowedControlChar(text: string, i: number): boolean {
  const code = text.charCodeAt(i);
  return code === 0x7f || (code <= 0x1f && code !== 0x09 && code !== 0x0a);
}

// Existing notes are not swept on load so a stored character goes when its text is next edited.
export function stripControlChars(text: string): string {
  let changed = false;
  let out = '';
  for (let i = 0; i < text.length; i++) {
    if (isDisallowedControlChar(text, i)) {
      changed = true;
      continue;
    }
    out += text[i];
  }
  return changed ? out : text;
}

export function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n|\r|\v|\f/g, '\n');
}

// Declines while composing since the final text is not known yet.
export function controlCharTextInputGuard(): Plugin {
  return new Plugin({
    props: {
      handleTextInput(view: EditorView, from: number, to: number, text: string) {
        if (view.composing) return false;
        const clean = stripControlChars(text);
        if (clean === text) return false;
        view.dispatch(view.state.tr.insertText(clean, from, to).scrollIntoView());
        return true;
      },
    },
  });
}

const controlCharKey = new PluginKey('mnemo-control-char-guard');

// Tags its own transaction so it cannot retrigger itself.
export function controlCharGuard(): Plugin {
  return new Plugin({
    key: controlCharKey,
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;
      if (transactions.every((tr) => tr.getMeta(controlCharKey) === true)) return null;
      if (transactions.some(isHistoryRestore)) return null;

      const ranges = changedRanges(transactions);
      if (ranges.length === 0) return null;

      // A set so a position is deleted once even when two ranges share a text node.
      const positions = new Set<number>();
      for (const range of ranges) {
        const from = Math.max(0, range.from);
        const to = Math.min(newState.doc.content.size, range.to);
        if (from >= to) continue;
        newState.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isText) return true;
          const original = node.text ?? '';
          for (let i = 0; i < original.length; i++) {
            if (isDisallowedControlChar(original, i)) positions.add(pos + i);
          }
          return true;
        });
      }
      if (positions.size === 0) return null;

      // One delete per character right to left so the caret and marks map through.
      const sorted = Array.from(positions).sort((a, b) => b - a);
      const tr = newState.tr;
      for (const at of sorted) tr.delete(at, at + 1);
      tr.setMeta(controlCharKey, true);
      return tr;
    },
  });
}
