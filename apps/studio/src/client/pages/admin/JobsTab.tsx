import { t } from '@nasaq/i18n';
import { Card, Spinner } from '@nasaq/ui';
import { admin } from '../../admin';
import { Failed, when } from './Failed';
import { useCall } from './useCall';

/** Videos that failed or run too long, with what the provider said. */
export function JobsTab() {
  const { state, reload } = useCall(admin.jobs, 'jobs');
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  if (state.data.jobs.length === 0) return <p className="muted">{t('admin.jobs.empty')}</p>;
  return (
    <Card>
      <ul className="admin-list">
        {state.data.jobs.map((j) => (
          <li key={j.id} className="stack">
            <strong className={j.stuck ? undefined : 'status-down'}>
              {j.stuck
                ? t('admin.jobs.stuck', { when: when(j.createdAt) })
                : `${t('admin.jobs.failed')}: ${t(`generation.failed.${j.failure ?? 'internal'}`)}`}
            </strong>
            <span dir="auto">{t('admin.jobs.owner', { phone: j.ownerPhone })}</span>
            <span className="muted" dir="auto">
              {t('admin.jobs.model', { model: j.videoModel })}
            </span>
            <span className="muted admin-number">
              {t('admin.jobs.cost', { amount: j.costUsd.toFixed(2), count: j.credits })}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
