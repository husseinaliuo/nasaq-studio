import { t } from '@nasaq/i18n';
import { Card, Spinner } from '@nasaq/ui';
import { admin } from '../../admin';
import { Failed } from './Failed';
import { useCall } from './useCall';

const usd = (amount: number) => t('admin.overview.usd', { amount: amount.toFixed(2) });

export function OverviewTab() {
  const { state, reload } = useCall(admin.overview, 'overview');
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  const o = state.data.overview;
  const rows: [string, string | number][] = [
    [t('admin.overview.users'), o.users.total],
    [t('admin.overview.newToday'), o.users.newToday],
    [t('admin.overview.openReports'), o.openReports],
    [t('admin.overview.videosToday'), o.videos.today],
    [t('admin.overview.running'), o.videos.running],
    [t('admin.overview.done'), o.videos.done],
    [t('admin.overview.failed'), o.videos.failed],
    [t('admin.overview.costToday'), usd(o.costUsd.today)],
    [t('admin.overview.costScenarios'), usd(o.costUsd.scenarios)],
    [t('admin.overview.costVideos'), usd(o.costUsd.videos)],
    [t('admin.overview.creditsCharged'), o.credits.charged],
    [t('admin.overview.creditsHeld'), o.credits.held],
  ];
  return (
    <Card>
      <ul className="status-list">
        {rows.map(([label, value]) => (
          <li key={label}>
            <span>{label}</span>
            <strong className="admin-number">{value}</strong>
          </li>
        ))}
      </ul>
    </Card>
  );
}
