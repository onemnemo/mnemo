import { useT } from '@/i18n/useT';
import { useSettingValue } from '@/settings/store';

/** The setting stores the translated label so it is matched against the current language. */

/** Matches the px-14 class on the column. */
const GUTTER = 56;

export const EDITOR_WIDTH_KEY = 'Editor.Width';

const WIDTHS = [
  { labelKey: 'SuperCompact', measure: 560 },
  { labelKey: 'Compact', measure: 640 },
  { labelKey: 'Wide', measure: 720 },
  { labelKey: 'SuperWide', measure: 960 },
] as const;

export interface EditorWidthOption {
  readonly value: string;
  readonly measure: number;
}

export function useEditorWidthOptions(): EditorWidthOption[] {
  const t = useT();
  return WIDTHS.map((w) => ({ value: t('Settings', w.labelKey), measure: w.measure }));
}

export function useEditorMeasure(): { measure: number; maxWidth: number; value: string } {
  const t = useT();
  const options = useEditorWidthOptions();
  const fallback = t('Settings', 'Wide');
  const value = useSettingValue(EDITOR_WIDTH_KEY, fallback);

  const measure = (options.find((option) => option.value === value) ?? options[2]).measure;

  return { measure, maxWidth: measure + GUTTER * 2, value };
}
