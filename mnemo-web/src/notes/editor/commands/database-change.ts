// A database block only names its database, so deleting the block alone would lose the rows.
// The app does the database's part through a service.

import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { asOwnUndoStep, undo } from '../history';
import type { DatabaseBlockServices } from '../registry/types';

const servicesKey = new PluginKey<DatabaseBlockServices | undefined>('mnemo-database-blocks');

/** The databases each open note has sent to Trash and does not show again yet. */
const trashed = new WeakMap<EditorView, Set<string>>();

export function databaseBlocksPlugin(services: DatabaseBlockServices | undefined): Plugin {
  return new Plugin({
    key: servicesKey,
    state: { init: () => services, apply: (_tr, held) => held },
    // An undo or a paste returns the block without passing through here, and the database has to come back with it.
    view: () => ({
      update(view, previous) {
        const away = trashed.get(view);
        if (!away || away.size === 0) return;
        const { doc } = view.state;
        const start = doc.content.findDiffStart(previous.doc.content);
        const end = doc.content.findDiffEnd(previous.doc.content);
        if (start === null || end === null) return;
        let back = false;
        // Only what changed is read, so typing in a long note stays cheap.
        doc.nodesBetween(start, Math.max(start + 1, end.a), (node) => {
          if (node.type.name === 'database' && away.delete(String(node.attrs.databaseId ?? ''))) back = true;
          return !node.isTextblock;
        });
        // The note counts as unchanged until the dispatch has returned, and a save asked for here would write nothing.
        if (back) queueMicrotask(() => void services?.returned());
      },
    }),
  });
}

/** The notes with a delete question on its way or open. A held key would otherwise ask once for each repeat. */
const asking = new WeakSet<EditorView>();

/** The databases shown in a note. */
function databasesIn(doc: PMNode): Set<string> {
  const shown = new Set<string>();
  doc.descendants((node) => {
    const id = node.type.name === 'database' ? String(node.attrs.databaseId ?? '') : '';
    if (id !== '') shown.add(id);
    return !node.isTextblock;
  });
  return shown;
}

/**
 * Dispatches a delete or a move made of whole blocks. One that takes the last block of a database asks
 * first and sends the database to Trash. It finishes later, so `build` runs again on the state of that moment.
 *
 * False when there is nothing to dispatch. `done` runs after the dispatch.
 */
export function dispatchBlockChange(
  view: EditorView,
  build: (state: EditorState) => Transaction | null,
  done: () => void = () => {},
): boolean {
  const tr = build(view.state);
  if (!tr) return false;

  const services = servicesKey.getState(view.state);
  const before = services ? databasesIn(tr.before) : new Set<string>();
  if (services && before.size > 0) {
    const after = databasesIn(tr.doc);
    const dropped = [...before].filter((id) => !after.has(id));
    if (dropped.length > 0) {
      if (!asking.has(view)) void deleteAfterAsking(view, services, dropped, build, done);
      return true;
    }
  }

  view.dispatch(tr);
  done();
  return true;
}

async function deleteAfterAsking(
  view: EditorView,
  services: DatabaseBlockServices,
  databaseIds: readonly string[],
  build: (state: EditorState) => Transaction | null,
  done: () => void,
): Promise<void> {
  asking.add(view);
  const confirmed = await services.confirmDelete(databaseIds).finally(() => asking.delete(view));
  if (view.isDestroyed) return;
  const tr = confirmed ? build(view.state) : null;
  if (!tr) {
    view.focus();
    return;
  }

  const before = view.state.doc;
  view.dispatch(asOwnUndoStep(tr));
  done();
  const after = view.state.doc;
  const away = trashed.get(view) ?? new Set();
  trashed.set(view, away);
  for (const id of databaseIds) away.add(id);
  await services.moveToTrash(databaseIds, {
    putBack: () => {
      if (view.isDestroyed) return false;
      if (view.state.doc === after) undo(view.state, view.dispatch);
      else putBlocksBack(view, before, databaseIds);
      return true;
    },
    isBack: (id) => !away.has(id),
  });
}

/** Puts the database blocks alone back, each below the block it followed, in a note edited since. */
function putBlocksBack(view: EditorView, before: PMNode, databaseIds: readonly string[]): void {
  const tr = view.state.tr;
  const missing = new Set(databaseIds);
  for (const id of databasesIn(tr.doc)) missing.delete(id);

  const ends = new Map<unknown, number>();
  tr.doc.forEach((node, pos) => ends.set(node.attrs.sid, pos + node.nodeSize));

  const returned: { pos: number; node: PMNode }[] = [];
  let below = 0;
  before.forEach((top, start) => {
    below = ends.get(top.attrs.sid) ?? below;
    before.nodesBetween(start, start + top.nodeSize, (node) => {
      if (node.type.name === 'database' && missing.delete(String(node.attrs.databaseId ?? ''))) {
        returned.push({ pos: below, node });
      }
      return !node.isTextblock;
    });
  });
  // Back to front keeps the earlier positions valid.
  for (const { pos, node } of returned.reverse()) tr.insert(pos, node);
  if (tr.docChanged) view.dispatch(asOwnUndoStep(tr));
}
