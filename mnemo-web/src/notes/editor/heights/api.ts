import { apiFetch, apiSend } from '@/api/client';

// The Host refuses a larger batch.
export const MAX_BATCH = 20000;

export interface HeightRows {
  readonly sids: string[];
  readonly hashes: number[];
  readonly heights: number[];
}

export function fetchHeights(noteId: string, profile: number, width: number): Promise<HeightRows> {
  return apiFetch<HeightRows>(`/notes/${noteId}/heights?profile=${String(profile)}&width=${String(width)}`);
}

export function putHeights(noteId: string, profile: number, width: number, rows: HeightRows): Promise<void> {
  return apiSend(`/notes/${noteId}/heights`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile, width, ...rows }),
  });
}
