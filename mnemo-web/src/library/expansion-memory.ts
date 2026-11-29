const COLLAPSED_FOLDERS_KEY = 'mnemo.notes.collapsed-folders';
const EXPANDED_NOTES_KEY = 'mnemo.notes.expanded-notes';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // A blocked store only loses the memory.
  }
}

function readIds(key: string): ReadonlySet<string> {
  const raw = read(key);
  if (!raw) return new Set();

  try {
    const parsed: unknown = JSON.parse(raw);
    // Another writer can leave any shape. Treat it as absent.
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string' && value.length > 0));
  } catch {
    return new Set();
  }
}

function writeIds(key: string, ids: ReadonlySet<string>): void {
  if (ids.size === 0) {
    write(key, null);
    return;
  }
  // Sorted so an unchanged set stores identical bytes.
  write(key, JSON.stringify([...ids].sort()));
}

// The same set comes back when nothing is stale so the caller can skip an update.
function keepLive(ids: ReadonlySet<string>, liveIds: Iterable<string>): ReadonlySet<string> {
  const live = new Set(liveIds);
  const next = new Set<string>();
  for (const id of ids) if (live.has(id)) next.add(id);
  return next.size === ids.size ? ids : next;
}

// Storing collapsed ids lets a new folder start open.
export function readCollapsedFolders(): ReadonlySet<string> {
  return readIds(COLLAPSED_FOLDERS_KEY);
}

export function rememberCollapsedFolders(ids: ReadonlySet<string>): void {
  writeIds(COLLAPSED_FOLDERS_KEY, ids);
}

export function pruneCollapsedFolders(
  collapsed: ReadonlySet<string>,
  folderIds: Iterable<string>,
): ReadonlySet<string> {
  return keepLive(collapsed, folderIds);
}

// Storing expanded ids means a lost key folds everything instead of opening thousands of notes.
export function readExpandedNotes(): ReadonlySet<string> {
  return readIds(EXPANDED_NOTES_KEY);
}

export function rememberExpandedNotes(ids: ReadonlySet<string>): void {
  writeIds(EXPANDED_NOTES_KEY, ids);
}

export function pruneExpandedNotes(
  expanded: ReadonlySet<string>,
  noteIds: Iterable<string>,
): ReadonlySet<string> {
  return keepLive(expanded, noteIds);
}
