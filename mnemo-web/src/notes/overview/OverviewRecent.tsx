import { ModuleHomeSection } from '@/components/module-home/ModuleHomeSection';
import { MODULE_HOME_SECTION_LABEL } from '@/components/module-home/ModuleHomeToolbar';
import { useT } from '@/i18n/useT';

import type { OverviewRow } from './overview-model';
import { RecentTile } from './RecentTile';

/** The newest few pages, wherever they are filed. */
export function OverviewRecent({ rows, now }: { rows: readonly OverviewRow[]; now: number }) {
  const t = useT();

  return (
    <ModuleHomeSection aria-label={t('Notes', 'OverviewJumpBackIn')}>
      <h2 className={MODULE_HOME_SECTION_LABEL}>
        {t('Notes', 'OverviewJumpBackIn')}
      </h2>
      <div className="grid grid-cols-3 gap-3">
        {rows.map((row) => (
          <RecentTile key={row.id} row={row} now={now} />
        ))}
      </div>
    </ModuleHomeSection>
  );
}
