import { TextSelection, type Command, type EditorState, type SelectionRange } from 'prosemirror-state';
import type { Mark, MarkType, Node as PMNode } from 'prosemirror-model';
import { asOwnUndoStep } from '../history';

// An empty array means none while null inherits from the caret.
export const clearStoredMarks: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.$cursor) return false;
  const current = state.storedMarks ?? sel.$cursor.marks();
  if (current.length === 0) return false;
  if (dispatch) dispatch(state.tr.setStoredMarks([]));
  return true;
};

// Sub and sup exclude each other here because the wire format can hold both.
type FlagKind = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'highlight';
export type SwatchKind = 'backgroundColor' | 'foregroundColor';
type ScriptKind = 'subscript' | 'superscript';

export type ToggleKind = FlagKind | SwatchKind | ScriptKind;

interface Policy {
  readonly markName: string;
  readonly family: 'flag' | 'swatch' | 'script';
  readonly excludes?: string;
}

const POLICY: Record<ToggleKind, Policy> = {
  bold: { markName: 'strong', family: 'flag' },
  italic: { markName: 'em', family: 'flag' },
  underline: { markName: 'underline', family: 'flag' },
  strikethrough: { markName: 'strike', family: 'flag' },
  code: { markName: 'codeMark', family: 'flag' },
  highlight: { markName: 'highlight', family: 'flag' },
  backgroundColor: { markName: 'bgSwatch', family: 'swatch' },
  foregroundColor: { markName: 'fgSwatch', family: 'swatch' },
  subscript: { markName: 'sub', family: 'script', excludes: 'sup' },
  superscript: { markName: 'sup', family: 'script', excludes: 'sub' },
};

function markOfType(marks: readonly Mark[], type: MarkType): Mark | undefined {
  return marks.find((m) => m.type === type);
}

function swatchToken(mark: Mark | undefined): string | null {
  if (!mark) return null;
  return typeof mark.attrs.token === 'string' ? mark.attrs.token : null;
}

interface Span {
  readonly from: number;
  readonly to: number;
}

function spansOf(ranges: readonly SelectionRange[]): Span[] {
  return ranges.map(({ $from, $to }) => ({ from: $from.pos, to: $to.pos }));
}

// Splitting the selection lets a range from a heading into a paragraph still format the paragraph.
export function applicableRanges(
  doc: PMNode,
  ranges: readonly SelectionRange[],
  type: MarkType,
): Span[] {
  const out: Span[] = [];
  for (const { $from, $to } of ranges) {
    doc.nodesBetween($from.pos, $to.pos, (node, pos, parent) => {
      if (!node.inlineContent || !node.type.allowsMarkType(type)) return true;
      const forced: unknown = parent?.type.spec.forcedMarks;
      if (Array.isArray(forced) && forced.includes(type.name)) return false;
      const from = Math.max($from.pos, pos + 1);
      const to = Math.min($to.pos, pos + 1 + node.content.size);
      if (to >= from) out.push({ from, to });
      return false;
    });
  }
  return out;
}

function rangeAllHave(
  doc: PMNode,
  spans: readonly Span[],
  type: MarkType,
  wantToken: string | null,
): boolean {
  let sawInline = false;
  let all = true;
  for (const { from, to } of spans) {
    doc.nodesBetween(from, to, (node) => {
      if (!node.isInline) return true;
      sawInline = true;
      const mark = markOfType(node.marks, type);
      const has = wantToken === null ? !!mark : swatchToken(mark) === wantToken;
      if (!has) all = false;
      return false;
    });
  }
  return sawInline && all;
}

export function toggleFormat(kind: ToggleKind, token?: string): Command {
  const policy = POLICY[kind];
  return (state, dispatch) => {
    const type = state.schema.marks[policy.markName];
    if (!type) return false;
    // A swatch without a token would insert a mark with an empty attribute.
    if (policy.family === 'swatch' && !token) return false;

    const attrs = policy.family === 'swatch' ? { token } : null;
    const wantToken = policy.family === 'swatch' ? (token as string) : null;
    const excludeType = policy.excludes ? state.schema.marks[policy.excludes] : undefined;

    const sel = state.selection;
    const targets = applicableRanges(state.doc, sel.ranges, type);
    if (targets.length === 0) return false;

    if (sel instanceof TextSelection && sel.$cursor) {
      const current = state.storedMarks ?? sel.$cursor.marks();
      const active =
        policy.family === 'swatch'
          ? swatchToken(markOfType(current, type)) === wantToken
          : !!markOfType(current, type);
      if (dispatch) {
        const tr = state.tr;
        if (active) {
          tr.removeStoredMark(type);
        } else {
          tr.addStoredMark(type.create(attrs ?? undefined));
          if (excludeType) tr.removeStoredMark(excludeType);
        }
        dispatch(tr);
      }
      return true;
    }

    if (dispatch) {
      // Computed here because every toolbar button dry-runs the command on each state change.
      const allHave = rangeAllHave(state.doc, targets, type, wantToken);
      const tr = state.tr;
      for (const { from, to } of targets) {
        if (allHave) {
          tr.removeMark(from, to, type);
        } else {
          tr.addMark(from, to, type.create(attrs ?? undefined));
          if (excludeType) tr.removeMark(from, to, excludeType);
        }
      }
      // The collapsed caret branch is not an undo step since it changes no document.
      dispatch(asOwnUndoStep(tr.scrollIntoView()));
    }
    return true;
  };
}

/** toggleFormat refuses without a token so the picker's clear cell needs this. */
export function clearSwatch(kind: SwatchKind): Command {
  const policy = POLICY[kind];
  return (state, dispatch) => {
    const type = state.schema.marks[policy.markName];
    if (!type) return false;

    const sel = state.selection;
    if (sel instanceof TextSelection && sel.$cursor) {
      const current = state.storedMarks ?? sel.$cursor.marks();
      if (!markOfType(current, type)) return false;
      if (dispatch) dispatch(state.tr.removeStoredMark(type));
      return true;
    }

    let any = false;
    for (const { $from, $to } of sel.ranges) {
      state.doc.nodesBetween($from.pos, $to.pos, (node) => {
        if (!node.isInline) return true;
        if (markOfType(node.marks, type)) any = true;
        return false;
      });
    }
    if (!any) return false;
    if (dispatch) {
      let tr = state.tr;
      for (const { $from, $to } of sel.ranges) tr = tr.removeMark($from.pos, $to.pos, type);
      dispatch(asOwnUndoStep(tr.scrollIntoView()));
    }
    return true;
  };
}

// Uses the same helpers as toggleFormat so a button never disagrees with a click.
export function isFormatActive(state: EditorState, kind: ToggleKind, token?: string): boolean {
  const policy = POLICY[kind];
  const type = state.schema.marks[policy.markName];
  if (!type) return false;
  if (policy.family === 'swatch' && !token) return false;
  const wantToken = policy.family === 'swatch' ? (token as string) : null;

  const sel = state.selection;
  if (sel instanceof TextSelection && sel.$cursor) {
    const current = state.storedMarks ?? sel.$cursor.marks();
    return policy.family === 'swatch'
      ? swatchToken(markOfType(current, type)) === wantToken
      : !!markOfType(current, type);
  }
  return rangeAllHave(state.doc, spansOf(sel.ranges), type, wantToken);
}

// Uniformity decides so a partly coloured selection reads as mixed.
export function activeSwatchToken(state: EditorState, kind: SwatchKind): string | null {
  const policy = POLICY[kind];
  const type = state.schema.marks[policy.markName];
  if (!type) return null;

  const sel = state.selection;
  if (sel instanceof TextSelection && sel.$cursor) {
    const current = state.storedMarks ?? sel.$cursor.marks();
    return swatchToken(markOfType(current, type));
  }

  let token: string | null = null;
  let uniform = true;
  let sawInline = false;
  let first = true;
  for (const { $from, $to } of sel.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node) => {
      if (!node.isInline) return true;
      sawInline = true;
      const t = swatchToken(markOfType(node.marks, type));
      if (first) {
        token = t;
        first = false;
      } else if (t !== token) {
        uniform = false;
      }
      return false;
    });
  }
  return sawInline && uniform ? token : null;
}
