// A copy from another window or an earlier run has no entry so paste falls back to the HTML.

import type { Slice } from 'prosemirror-model';

export type ClipboardMode = 'blocks' | 'text';

interface BufferEntry {
  readonly nonce: string;
  readonly slice: Slice;
  readonly mode: ClipboardMode;
}

let current: BufferEntry | null = null;

export function stashSlice(slice: Slice, mode: ClipboardMode): string {
  const nonce = newNonce();
  current = { nonce, slice, mode };
  return nonce;
}

export function readStashedSlice(nonce: string): { slice: Slice; mode: ClipboardMode } | null {
  if (!current || current.nonce !== nonce) return null;
  return { slice: current.slice, mode: current.mode };
}

export function clearStashedSlice(): void {
  current = null;
}

function newNonce(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return `mnemo-${c.randomUUID()}`;
  // Older engines lack randomUUID so uniqueness only has to hold within a session.
  return `mnemo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
