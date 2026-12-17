import { t, type MessageKey } from '@nasaq/i18n';
import { Alert, Button, Card, IconAlert, IconCheck, IconNext, Skeleton } from '@nasaq/ui';
import { useCallback, useEffect, useState } from 'react';
import type { ServiceStatus } from '../../shared/health';
import { fetchHealth, type HealthResult } from '../api';
import { onLinkClick } from '../router';

const failureMessage: Record<'network' | 'server', MessageKey> = {
  network: 'errors.network',
  server: 'errors.server',
};

function StatusText({ status }: { status: ServiceStatus }) {
  return status === 'ok' ? (
    <span className="status-ok">
      <IconCheck />
      {t('status.statusOk')}
    </span>
  ) : (
    <span className="status-down">
      <IconAlert />
      {t('status.statusDown')}
    </span>
  );
}

function StatusCard() {
  const [result, setResult] = useState<HealthResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setResult(null);
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal).then(setResult, () => {});
    return () => controller.abort();
  }, [attempt]);

  if (result === null) {
    return (
      <Card title={t('status.services')}>
        <div className="stack" aria-busy="true">
          <span className="nasaq-visually-hidden">{t('common.loading')}</span>
          <Skeleton inlineSize="70%" />
          <Skeleton inlineSize="55%" />
          <Skeleton inlineSize="40%" />
        </div>
      </Card>
    );
  }

  if (result.kind === 'error') {
    return (
      <Card title={t('status.services')}>
        <Alert
          tone="danger"
          action={
            <Button variant="secondary" onClick={retry}>
              {t('common.retry')}
            </Button>
          }
        >
          {t(failureMessage[result.reason])}
        </Alert>
      </Card>
    );
  }

  const { data } = result;
  return (
    <Card title={t('status.services')}>
      <div className="stack">
        <ul className="status-list">
          <li>
            <span>{t('status.envLabel')}</span>
            <strong>{t(`env.${data.env}`)}</strong>
          </li>
          <li>
            <span>{t('status.database')}</span>
            <StatusText status={data.checks.database} />
          </li>
          <li>
            <span>{t('status.storage')}</span>
            <StatusText status={data.checks.storage} />
          </li>
        </ul>
        <p className="muted">{t('status.migrations', { count: data.migrations })}</p>
        <Alert tone={data.ok ? 'success' : 'warning'}>
          {t(data.ok ? 'status.allGood' : 'status.someDown')}
        </Alert>
      </div>
    </Card>
  );
}

/** The team's page: whether the database and the file store answer, and the design system. */
export function StatusPage() {
  return (
    <>
      <div className="page-intro">
        <h1>{t('status.title')}</h1>
        <p>{t('status.intro')}</p>
      </div>
      <StatusCard />
      <p>
        <a href="/design" onClick={onLinkClick} className="row">
          {t('status.designLink')}
          <IconNext />
        </a>
      </p>
    </>
  );
}
