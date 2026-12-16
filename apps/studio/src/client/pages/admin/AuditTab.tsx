import { t, type MessageKey } from '@nasaq/i18n';
import { Card, Spinner } from '@nasaq/ui';
import { admin } from '../../admin';
import { Failed, when } from './Failed';
import { useCall } from './useCall';

const KNOWN = new Set([
  'report_hide',
  'report_dismiss',
  'generation_hide',
  'user_suspend',
  'user_reinstate',
  'credits_grant',
  'announcement_send',
  'announcement_test',
]);
const actionText = (action: string) => {
  const key = action.replace('.', '_');
  return t(`admin.audit.actions.${KNOWN.has(key) ? key : 'other'}` as MessageKey);
};

export function AuditTab() {
  const { state, reload } = useCall(admin.audit, 'audit');
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  if (state.data.entries.length === 0) return <p className="muted">{t('admin.audit.empty')}</p>;
  return (
    <Card>
      <ul className="status-list">
        {state.data.entries.map((e) => (
          <li key={e.id}>
            <span>
              {t('admin.audit.entry', { who: e.actorPhone, action: actionText(e.action) })}
            </span>
            <span className="muted">{when(e.createdAt)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
