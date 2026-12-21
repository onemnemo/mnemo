// A database block only stores the id of its database. Deleting or copying just the block would lose the rows or
// show the same rows twice. The app therefore changes the database through a service.

import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { asOwnUndoStep, undo } from '../history';
import type { DatabaseBlockServices } from '../registry/types';

/** The copy that stands in for each database, by the id of the original. */
export type DatabaseCopies = ReadonlyMap<string, string>;

const NO_COPIES: DatabaseCopies = new Map();

const servicesKey = new PluginKey<DatabaseBlockServices | undefined>('mnemo-database-blocks');

/** The databases each open note has sent to Trash and does not show again yet. */
const trashed = new WeakMap<EditorView, Set<string>>();

export function databaseBlocksPlugin(services: DatabaseBlockServices | undefined): Plugin {
  return new Plugin({
    key: servicesKey,
    state: { init: () => services, apply: (_tr, held) => held },
    // An undo or a paste can return the block. The database has to be restored with it.
    view: () => ({
      update(view, previous) {
        const away = trashed.get(view);
        if (!away || away.size === 0) return;
        const { doc } = view.state;
        const start = doc.content.findDiffStart(previous.doc.content);
        const end = doc.content.findDiffEnd(previous.doc.content);
        if (start === null || end === null) return;
        let back = false;
        // Reads only what changed. Reading the whole note on every key is too slow for long notes.
        const to = Math.min(doc.content.size, Math.max(start + 1, end.a));
        doc.nodesBetween(start, to, (node) => {
          if (node.type.name === 'database' && away.delete(String(node.attrs.databaseId ?? ''))) back = true;
          return !node.isTextblock;
        });
        // The note counts as unchanged until the dispatch has returned. A save requested here would write nothing.
        if (back) queueMicrotask(() => void services?.returned());
      },
    }),
  });
}

/** The notes with a delete confirmation pending or open. Without this a held key would open one for each repeat. */
const asking = new WeakSet<EditorView>();

/** Pastes with databases run one after another. A later one then sees the block the earlier one inserted. */
let pasting: Promise<void> = Promise.resolve();

/** How many blocks show each database. */
function databasesIn(doc: PMNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants((node) => {
    const id = node.type.name === 'database' ? String(node.attrs.databaseId ?? '') : '';
    if (id !== '') counts.set(id, (counts.get(id) ?? 0) + 1);
    return !node.isTextblock;
  });
  return counts;
}

/** The databases a change adds a block for. */
function databasesAdded(tr: Transaction): string[] {
  const after = databasesIn(tr.doc);
  if (after.size === 0) return [];
  const before = databasesIn(tr.before);
  return [...after].filter(([id, count]) => count > (before.get(id) ?? 0)).map(([id]) => id);
}

/**
 * Dispatches a delete, a duplicate or a move of whole blocks. Removing the last block of a database asks for
 * confirmation and then sends the database to Trash. Adding a block for a database already in the note copies the
 * database first. Both finish later and `build` runs again on the state at that time. Returns false when there is
 * nothing to dispatch. `done` runs after the dispatch.
 */
export function dispatchBlockChange(
  view: EditorView,
  build: (state: EditorState, copies: DatabaseCopies) => Transaction | null,
  done: () => void = () => {},
): boolean {
  const tr = build(view.state, NO_COPIES);
  if (!tr) return false;

  const services = servicesKey.getState(view.state);
  const before = services ? databasesIn(tr.before) : new Map<string, number>();
  if (services && before.size > 0) {
    const after = databasesIn(tr.doc);
    const dropped = [...before.keys()].filter((id) => !after.has(id));
    if (dropped.length > 0) {
      if (!asking.has(view)) void deleteAfterAsking(view, services, dropped, (state) => build(state, NO_COPIES), done);
      return true;
    }
    const doubled = [...after].filter(([id, count]) => count > (before.get(id) ?? 0)).map(([id]) => id);
    if (doubled.length > 0) {
      void insertAfterCopying(view, services, doubled, build, done);
      return true;
    }
  }

  view.dispatch(tr);
  done();
  return true;
}

export interface PastedBlocks {
  build(state: EditorState, copies: DatabaseCopies): Transaction;
  send(tr: Transaction): void;
  /** Called when the paste has to wait. Returns what ends the wait. */
  hold(): () => void;
}

/**
 * Dispatches a paste. A database that is still shown by a block here or in another note is copied first. Any other
 * moves into this note with its rows as after a cut. Both finish later and `build` runs again on the state at that
 * time. Returns false when there is nothing to dispatch.
 */
export function dispatchPastedBlocks(view: EditorView, paste: PastedBlocks): boolean {
  const tr = paste.build(view.state, NO_COPIES);
  if (!tr.docChanged) return false;

  const services = servicesKey.getState(view.state);
  if (!services || databasesAdded(tr).length === 0) {
    paste.send(tr);
    return true;
  }
  const release = paste.hold();
  pasting = pasting
    .then(() => pasteDatabases(view, services, paste))
    .finally(release)
    .catch((error: unknown) => console.error('[notes] a paste with a database inserted nothing', error));
  return true;
}

async function pasteDatabases(
  view: EditorView,
  services: DatabaseBlockServices,
  paste: PastedBlocks,
): Promise<void> {
  const copies = new Map<string, string>();
  const made = new Set<string>();
  const moved = new Set<string>();
  // The note can change during each wait. The loop runs until there is nothing left to check or copy.
  while (!view.isDestroyed) {
    const tr = paste.build(view.state, copies);
    const here = databasesIn(tr.before);
    const open = databasesAdded(tr).filter((id) => !made.has(id) && (here.has(id) || !moved.has(id)));
    if (open.length === 0) {
      paste.send(tr);
      // Saved at once so the next paste in another note finds the database here.
      if (moved.size > 0) await services.returned();
      return;
    }

    const unseen = open.filter((id) => !here.has(id));
    const elsewhere = unseen.length > 0 ? await services.shownElsewhere(unseen) : new Set<string>();
    for (const id of unseen) if (!elsewhere.has(id)) moved.add(id);
    const shown = open.filter((id) => here.has(id) || elsewhere.has(id));
    if (shown.length === 0) continue;
    for (const [id, copy] of await services.copy(shown)) {
      copies.set(id, copy);
      made.add(copy);
    }
  }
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

async function insertAfterCopying(
  view: EditorView,
  services: DatabaseBlockServices,
  databaseIds: readonly string[],
  build: (state: EditorState, copies: DatabaseCopies) => Transaction | null,
  done: () => void,
): Promise<void> {
  let copies: DatabaseCopies;
  try {
    copies = await services.copy(databaseIds);
  } catch {
    // The service has said why. Without a copy there is nothing to insert.
    return;
  }
  if (view.isDestroyed) return;
  const tr = build(view.state, copies);
  if (!tr) return;
  view.dispatch(tr);
  done();
}

/** Puts only the database blocks back in a note that was edited since. Each goes below the block it followed. */
function putBlocksBack(view: EditorView, before: PMNode, databaseIds: readonly string[]): void {
  const tr = view.state.tr;
  const missing = new Set(databaseIds);
  for (const id of databasesIn(tr.doc).keys()) missing.delete(id);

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
