import { TextSelection, type Command, type EditorState } from 'prosemirror-state';
import type { Mark, Node as PMNode } from 'prosemirror-model';
import { asOwnUndoStep } from '../history';
import { isSafeUrl } from '../schema/safe-url';
import { linkTargetFromText, normalizeLinkTarget } from '../../model/autolink';
import { applicableRanges } from './commands';

function linkOf(marks: readonly Mark[]): Mark | undefined {
  return marks.find((m) => m.type.name === 'link');
}

/** Two links merge into one extent only when both agree. */
function sameLink(a: Mark, b: Mark | undefined): boolean {
  return !!b && a.type === b.type && String(a.attrs.href) === String(b.attrs.href);
}

function linkExtent(state: EditorState, pos: number, mark: Mark): { from: number; to: number } {
  let from = pos;
  let to = pos;
  for (;;) {
    const before = state.doc.resolve(from).nodeBefore;
    if (!before?.isInline || !sameLink(mark, linkOf(before.marks))) break;
    from -= before.nodeSize;
  }
  for (;;) {
    const after = state.doc.resolve(to).nodeAfter;
    if (!after?.isInline || !sameLink(mark, linkOf(after.marks))) break;
    to += after.nodeSize;
  }
  return { from, to };
}

export interface LinkEditContext {
  readonly from: number;
  readonly to: number;
  readonly href: string;
  readonly text: string;
  readonly hasLink: boolean;
}

export function linkContextAt(state: EditorState, pos: number): LinkEditContext | null {
  const mark = linkOf(state.doc.resolve(pos).marks());
  if (!mark) return null;
  const range = linkExtent(state, pos, mark);
  return {
    ...range,
    href: String(mark.attrs.href),
    text: state.doc.textBetween(range.from, range.to, '', '\ufffc'),
    hasLink: true,
  };
}

export function currentLinkContext(state: EditorState): LinkEditContext | null {
  const type = state.schema.marks.link;
  const selection = state.selection;
  if (!type || !(selection instanceof TextSelection)) return null;

  if (selection.$cursor) {
    const context = linkContextAt(state, selection.$cursor.pos);
    if (context) return context;
    if (!selection.$cursor.parent.type.allowsMarkType(type)) return null;
    return {
      from: selection.from,
      to: selection.to,
      href: '',
      text: '',
      hasLink: false,
    };
  }

  if (applicableRanges(state.doc, selection.ranges, type).length === 0) return null;
  const text = state.doc.textBetween(selection.from, selection.to, '\n', '\ufffc');
  const href = currentLinkHref(state);
  return {
    from: selection.from,
    to: selection.to,
    href: href ?? linkTargetFromText(text) ?? '',
    text,
    hasLink: href !== null,
  };
}

// It matches what a click does the same way isFormatActive does for toggled marks.
export function currentLinkHref(state: EditorState): string | null {
  if (!state.schema.marks.link) return null;
  const sel = state.selection;
  if (sel instanceof TextSelection && sel.$cursor) {
    const mark = linkOf(sel.$cursor.marks());
    return typeof mark?.attrs.href === 'string' ? mark.attrs.href : null;
  }
  let href: string | null = null;
  let uniform = true;
  let first = true;
  let sawInline = false;
  for (const { $from, $to } of sel.ranges) {
    state.doc.nodesBetween($from.pos, $to.pos, (node) => {
      if (!node.isInline) return true;
      sawInline = true;
      const mark = linkOf(node.marks);
      const h = typeof mark?.attrs.href === 'string' ? mark.attrs.href : null;
      if (first) {
        href = h;
        first = false;
      } else if (h !== href) {
        uniform = false;
      }
      return false;
    });
  }
  return sawInline && uniform ? href : null;
}

export function isLinkActive(state: EditorState): boolean {
  return currentLinkHref(state) !== null;
}

// A caret in source content cannot hold a link.
export function canEditLink(state: EditorState): boolean {
  return currentLinkContext(state) !== null;
}

export function isLinkableAddress(raw: string): boolean {
  const value = raw.trim();
  if (value.length === 0 || /\s/.test(value)) return false;
  return isSafeUrl(normalizeLinkTarget(value)) && /[.@:/#]/.test(value);
}

// The href is checked with isSafeUrl on the way in so no command builds a mark the schema refuses.
// The mark excludes its own type by default so addMark alone replaces an existing href.
export function applyLink(href: string): Command {
  return (state, dispatch) => {
    const type = state.schema.marks.link;
    const enteredHref = href.trim();
    const normalizedHref = normalizeLinkTarget(enteredHref);
    if (!type || !isSafeUrl(normalizedHref)) return false;
    const sel = state.selection;
    if (!(sel instanceof TextSelection)) return false;
    const context = currentLinkContext(state);
    if (!context) return false;

    if (!sel.empty) {
      const targets = applicableRanges(state.doc, sel.ranges, type);
      if (targets.length === 0) return false;
      if (dispatch) {
        const tr = state.tr;
        for (const { from, to } of targets) {
          tr.removeMark(from, to, state.schema.marks.noAutoLink);
          tr.addMark(from, to, type.create({ href: normalizedHref }));
        }
        dispatch(asOwnUndoStep(tr.scrollIntoView()));
      }
      return true;
    }

    const $cursor = sel.$cursor;
    if (!$cursor) return false;
    const mark = linkOf($cursor.marks());
    if (dispatch) {
      if (!mark) {
        const text = enteredHref;
        const tr = state.tr.insertText(text, $cursor.pos);
        tr.addMark($cursor.pos, $cursor.pos + text.length, type.create({ href: normalizedHref }));
        dispatch(asOwnUndoStep(tr.scrollIntoView()));
        return true;
      }
      const { from, to } = linkExtent(state, $cursor.pos, mark);
      const tr = state.tr.removeMark(from, to, state.schema.marks.noAutoLink);
      dispatch(asOwnUndoStep(tr.addMark(from, to, type.create({ href: normalizedHref })).scrollIntoView()));
    }
    return true;
  };
}

export function removeLink(): Command {
  return (state, dispatch) => {
    const type = state.schema.marks.link;
    if (!type) return false;
    const sel = state.selection;
    if (!(sel instanceof TextSelection)) return false;

    if (!sel.empty) {
      const linked: { from: number; to: number }[] = [];
      for (const { $from, $to } of sel.ranges) {
        state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
          if (!node.isInline) return true;
          if (linkOf(node.marks)) {
            linked.push({ from: Math.max($from.pos, pos), to: Math.min($to.pos, pos + node.nodeSize) });
          }
          return false;
        });
      }
      if (linked.length === 0) return false;
      if (dispatch) {
        const tr = state.tr;
        for (const range of linked) {
          tr.removeMark(range.from, range.to, type);
          if (state.schema.marks.noAutoLink) {
            tr.addMark(range.from, range.to, state.schema.marks.noAutoLink.create());
          }
        }
        dispatch(asOwnUndoStep(tr.scrollIntoView()));
      }
      return true;
    }

    const $cursor = sel.$cursor;
    if (!$cursor) return false;
    const mark = linkOf($cursor.marks());
    if (!mark) return false;
    if (dispatch) {
      const { from, to } = linkExtent(state, $cursor.pos, mark);
      const tr = state.tr.removeMark(from, to, type);
      if (state.schema.marks.noAutoLink) tr.addMark(from, to, state.schema.marks.noAutoLink.create());
      dispatch(asOwnUndoStep(tr.scrollIntoView()));
    }
    return true;
  };
}

export function linkAt(doc: PMNode, pos: number): string | null {
  const mark = linkOf(doc.resolve(pos).marks());
  return typeof mark?.attrs.href === 'string' ? mark.attrs.href : null;
}
