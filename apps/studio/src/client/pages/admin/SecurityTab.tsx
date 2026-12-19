import {
  SECURITY_ALERT_EVENTS_PER_HOUR,
  type AdminSecurityEvent,
  type SecurityEventKind,
} from '@nasaq/api';
import { formatNumber, t } from '@nasaq/i18n';
import { Card, Spinner } from '@nasaq/ui';
import { admin } from '../../admin';
import { Failed, when } from './Failed';
import { useCall } from './useCall';

/*
 * The Security tab (the owner's security review, 19 Dec 2026), for admins only: how many
 * suspicious things the server saw, of which kind, and the newest of them. It only reads.
 */

const SPANS = ['hour', 'day', 'week'] as const;

const kindText = (kind: SecurityEventKind) => t(`admin.security.kinds.${kind}`);

/** Kept left to right inside the Arabic line, so 0770 123 4567 never shows its groups reversed. */
const ltr = (text: string) => `\u2066${text}\u2069`;

function details(e: AdminSecurityEvent): string {
  const parts: string[] = [];
  if (e.phone) parts.push(t('admin.security.account', { phone: ltr(e.phone) }));
  if (e.phoneTail) parts.push(t('admin.security.phoneTail', { tail: ltr(e.phoneTail) }));
  if (e.address) parts.push(t('admin.security.address', { address: ltr(e.address) }));
  return parts.join(' · ');
}

export function SecurityTab() {
  const { state, reload } = useCall(admin.security, 'security');
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  const { counts, byKind, events, lastAlertAt } = state.data.security;
  return (
    <div className="stack">
      <p className="muted">{t('admin.security.intro')}</p>
      <div className="tiles tiles--compact">
        {SPANS.map((span) => (
          <div className="tile" key={span}>
            <p className="tile__label">{t(`admin.security.counts.${span}`)}</p>
            <p className="tile__value admin-number">{formatNumber(counts[span])}</p>
          </div>
        ))}
      </div>
      <Card>
        <div className="stack">
          <p>
            {lastAlertAt
              ? t('admin.security.lastAlert', { when: when(lastAlertAt) })
              : t('admin.security.noAlert')}
          </p>
          <p className="muted">
            {t('admin.security.alertRule', { count: SECURITY_ALERT_EVENTS_PER_HOUR })}
          </p>
        </div>
      </Card>
      {byKind.length > 0 && (
        <Card title={t('admin.security.byKindTitle')}>
          <table className="chart__table">
            <thead>
              <tr>
                <th scope="col">{t('admin.security.kindColumn')}</th>
                <th scope="col">{t('admin.security.byKindDay')}</th>
                <th scope="col">{t('admin.security.byKindWeek')}</th>
              </tr>
            </thead>
            <tbody>
              {byKind.map((k) => (
                <tr key={k.kind}>
                  <th scope="row">{kindText(k.kind)}</th>
                  <td>{formatNumber(k.day)}</td>
                  <td>{formatNumber(k.week)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      <Card title={t('admin.security.eventsTitle')}>
        {events.length === 0 ? (
          <p className="muted">{t('admin.security.empty')}</p>
        ) : (
          <ul className="status-list">
            {events.map((e) => (
              <li key={e.id}>
                <span className="security-event">
                  <span>{kindText(e.kind)}</span>
                  {details(e) && <span className="muted">{details(e)}</span>}
                </span>
                <span className="muted">{when(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
