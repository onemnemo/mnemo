// Kept outside view.dom because a node there triggers ProseMirror's defensive NodeView rebuilds.

export interface PasteProgressSnapshot {
  readonly active: boolean;
  readonly total: number;
  readonly done: number;
  readonly onCancel: (() => void) | null;
}

export interface PasteProgressReporter {
  begin(total: number, onCancel: () => void): void;
  advance(done: number): void;
  end(): void;
}

const idle: PasteProgressSnapshot = { active: false, total: 0, done: 0, onCancel: null };
let snapshot: PasteProgressSnapshot = idle;
const listeners = new Set<() => void>();

function emit(next: PasteProgressSnapshot): void {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribePasteProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stable between emits. A new object on each read would make useSyncExternalStore loop. */
export function pasteProgressSnapshot(): PasteProgressSnapshot {
  return snapshot;
}

export const storePasteProgress: PasteProgressReporter = {
  begin(total, onCancel) {
    emit({ active: true, total, done: 0, onCancel });
  },
  advance(done) {
    if (snapshot.active) emit({ ...snapshot, done });
  },
  end() {
    if (snapshot.active) emit(idle);
  },
};

export const silentPasteProgress: PasteProgressReporter = {
  begin() {},
  advance() {},
  end() {},
};
