import { useSettingValue } from '@/settings/store';

export const EQUATION_ALIGN_KEY = 'Editor.EquationAlign';

export function useEquationAlign(): 'centre' | 'left' {
  return useSettingValue(EQUATION_ALIGN_KEY, 'centre') === 'left' ? 'left' : 'centre';
}
