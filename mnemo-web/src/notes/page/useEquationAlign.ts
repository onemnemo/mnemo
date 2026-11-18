import { useSettingValue } from '@/settings/store';

export const EQUATION_ALIGN_KEY = 'Editor.EquationAlign';

/** The Block equations setting as the attribute the note stylesheet keys on. Centred unless it says left. */
export function useEquationAlign(): 'centre' | 'left' {
  return useSettingValue(EQUATION_ALIGN_KEY, 'centre') === 'left' ? 'left' : 'centre';
}
