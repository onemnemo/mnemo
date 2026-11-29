import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import type { DocRange } from '../pipeline/invariants';
import { spansToRebuild, staleIn } from '../pipeline/rebuild-spans';
import { isPlainLanguage, tokenize, type TokenKind } from './syntax';

const highlightKey = new PluginKey<DecorationSet>('notes-code-highlight');

// Relative to the line's content so the cache survives a move.
interface Span {
  readonly from: number;
  readonly to: number;
  readonly kind: TokenKind;
}

// Keyed by line and language since changing the language leaves the line node unchanged.
const cache = new WeakMap<PMNode, Map<string, readonly Span[]>>();

// An inline atom projects many characters from one position so offsets would not line up.
function plainTextOf(line: PMNode): string | null {
  let text = '';
  let ok = true;
  line.content.forEach((child) => {
    if (!child.isText) {
      ok = false;
      return;
    }
    text += child.text ?? '';
  });
  return ok ? text : null;
}

function spansFor(line: PMNode, language: string): readonly Span[] {
  let byLanguage = cache.get(line);
  if (!byLanguage) {
    byLanguage = new Map();
    cache.set(line, byLanguage);
  }
  const cached = byLanguage.get(language);
  if (cached) return cached;

  const text = plainTextOf(line);
  const spans: Span[] = [];
  if (text !== null) {
    let at = 0;
    for (const token of tokenize(text, language)) {
      const to = at + token.text.length;
      if (token.kind !== 'plain') spans.push({ from: at, to, kind: token.kind });
      at = to;
    }
  }
  byLanguage.set(language, spans);
  return spans;
}

function decorationsIn(doc: PMNode, range: DocRange): Decoration[] {
  const decos: Decoration[] = [];

  doc.nodesBetween(range.from, range.to, (node, pos) => {
    if (node.type.name !== 'codeBlock') return true;
    const language = String(node.attrs.language ?? '');
    if (isPlainLanguage(language)) return false;

    const line = node.firstChild;
    if (!line || line.type.name !== 'codeLine') return false;

    // The block opens at pos so its line sits at pos + 1 and its content at pos + 2.
    const base = pos + 2;
    for (const span of spansFor(line, language)) {
      decos.push(
        Decoration.inline(base + span.from, base + span.to, { class: `notes-tok-${span.kind}` }),
      );
    }
    return false;
  });

  return decos;
}

export function codeHighlightDecorations(doc: PMNode): Decoration[] {
  return decorationsIn(doc, { from: 0, to: doc.content.size });
}

// Adds no step so the note is not marked dirty.
export function codeHighlightPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: highlightKey,
    state: {
      init: (_config, state) => DecorationSet.create(state.doc, codeHighlightDecorations(state.doc)),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged) return old;
        let next = old.map(tr.mapping, newState.doc);
        for (const span of spansToRebuild(newState.doc, tr)) {
          next = next.remove(staleIn(next, span));
          next = next.add(newState.doc, decorationsIn(newState.doc, span));
        }
        return next;
      },
    },
    props: {
      decorations(this: Plugin<DecorationSet>, state: EditorState) {
        return this.getState(state);
      },
    },
  });
}
