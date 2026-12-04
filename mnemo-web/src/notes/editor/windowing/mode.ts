import { getSettingValue } from '@/settings/store';

export type WindowingSetting = 'off' | 'on' | 'auto';

// Auto turns windowing on from this many top-level blocks.
export const AUTO_BLOCK_THRESHOLD = 300;

export function windowingSetting(): WindowingSetting {
  const value = getSettingValue('Notes.Windowing', 'off');
  return value === 'on' || value === 'auto' ? value : 'off';
}

export function windowingActiveFor(setting: WindowingSetting, blockCount: number): boolean {
  if (setting === 'on') return true;
  return setting === 'auto' && blockCount > AUTO_BLOCK_THRESHOLD;
}

// The same rule at every call site, so the layout rules and the node views agree.
export function windowingActive(blockCount: number): boolean {
  return windowingActiveFor(windowingSetting(), blockCount);
}
