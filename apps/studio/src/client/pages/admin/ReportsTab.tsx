import type { AdminReport, ReportDecision } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Card, Spinner } from '@nasaq/ui';
import { useState } from 'react';
import { admin } from '../../admin';
import { AccountControl } from './AccountControl';
import { Failed, when } from './Failed';
import { useCall } from './useCall';

export function ReportsTab({ canSuspend }: { canSuspend: boolean }) {
  const [status, setStatus] = useState<'open' | 'reviewed'>('open');
  const { state, reload } = useCall(() => admin.reports(status), status);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="section">
      <div className="row" role="group">
        {(['open', 'reviewed'] as const).map((s) => (
          <Button
            key={s}
            variant={status === s ? 'primary' : 'secondary'}
            aria-pressed={status === s}
            onClick={() => {
              setNotice(null);
              setStatus(s);
            }}
          >
            {t(`admin.reports.${s}`)}
          </Button>
        ))}
      </div>
      {notice && <Alert tone="success">{notice}</Alert>}
      {state.kind === 'loading' && <Spinner />}
      {state.kind === 'error' && <Failed network={state.network} retry={reload} />}
      {state.kind === 'ready' &&
        (state.data.reports.length === 0 ? (
          <p className="muted">
            {status === 'open' ? t('admin.reports.empty') : t('admin.reports.emptyReviewed')}
          </p>
        ) : (
          state.data.reports.map((r) => (
            <ReportCard
              key={r.id}
              report={r}
              canSuspend={canSuspend}
              onDecided={() => {
                setNotice(t('admin.reports.decided'));
                reload();
              }}
            />
          ))
        ))}
    </div>
  );
}

function ReportCard({
  report: r,
  canSuspend,
  onDecided,
}: {
  report: AdminReport;
  canSuspend: boolean;
  onDecided: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<ReportDecision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const g = r.generation;

  const decide = async (decision: ReportDecision) => {
    setBusy(decision);
    setError(null);
    const res = await admin.decide(r.id, decision);
    setBusy(null);
    if (res.ok) onDecided();
    else setError(res.code === 'network' ? t('errors.network') : t('errors.server'));
  };

  return (
    <Card title={t(`report.reasons.${r.reason}`)}>
      <div className="stack">
        <p className="muted">{when(r.createdAt)}</p>
        <p dir="auto">{t('admin.reports.reporter', { phone: r.reporterPhone })}</p>
        {r.note && <p dir="auto">{t('admin.reports.note', { note: r.note })}</p>}
        {!g ? (
          <p className="muted">{t('admin.reports.noVideo')}</p>
        ) : (
          <>
            <p dir="auto">{t('admin.reports.owner', { phone: g.ownerPhone })}</p>
            {g.ownerStatus === 'suspended' && (
              <p className="muted">{t('admin.account.ownerSuspended')}</p>
            )}
            {g.videoUrl ? (
              <video className="admin-video" src={g.videoUrl} controls preload="metadata" />
            ) : (
              <p className="muted">
                {g.hidden ? t('admin.reports.hidden') : t('admin.reports.noLink')}
              </p>
            )}
            <details>
              <summary>{t('admin.reports.prompt')}</summary>
              <p dir="ltr" className="admin-prompt">
                {g.prompt}
              </p>
            </details>
            {canSuspend && (
              <AccountControl userId={g.ownerId} status={g.ownerStatus} onChanged={onDecided} />
            )}
          </>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {r.status === 'open' && (
          <>
            {confirming && <p className="muted">{t('admin.reports.confirmHint')}</p>}
            <div className="row">
              <Button
                variant="secondary"
                loading={busy === 'dismiss'}
                disabled={busy !== null}
                onClick={() => void decide('dismiss')}
              >
                {t('admin.reports.keep')}
              </Button>
              {g && !g.hidden && (
                <Button
                  variant="danger"
                  loading={busy === 'hide'}
                  disabled={busy !== null}
                  onClick={() => (confirming ? void decide('hide') : setConfirming(true))}
                >
                  {confirming ? t('admin.reports.confirmHide') : t('admin.reports.hide')}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}
