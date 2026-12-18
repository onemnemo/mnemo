import { create } from 'zustand';

interface TagPickerRequests {
  count: number;
  request: () => void;
}

// The page menu asks for the picker on touch, where the + button is not shown.
const useStore = create<TagPickerRequests>((set) => ({
  count: 0,
  request: () => set((state) => ({ count: state.count + 1 })),
}));

export const useTagPickerRequests = () => useStore((state) => state.count);

export function requestTagPicker(): void {
  useStore.getState().request();
}
