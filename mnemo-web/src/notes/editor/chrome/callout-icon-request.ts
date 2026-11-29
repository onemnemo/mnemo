import { create } from 'zustand';

/** The picker re-locates the block by sid so a moved block is still found. */
export interface CalloutIconRequest {
  readonly pos: number;
  readonly sid: string;
}

interface CalloutIconState {
  request: CalloutIconRequest | null;
  open: (request: CalloutIconRequest) => void;
  close: () => void;
}

export const useCalloutIcon = create<CalloutIconState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));

export function calloutIconRequest(): CalloutIconRequest | null {
  return useCalloutIcon.getState().request;
}

export function openCalloutIcon(request: CalloutIconRequest): void {
  useCalloutIcon.getState().open(request);
}

export function closeCalloutIcon(): void {
  useCalloutIcon.getState().close();
}
