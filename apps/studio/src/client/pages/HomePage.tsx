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
      {t('home.statusOk')}
    </span>
  ) : (
    <span className="status-down">
      <IconAlert />
      {t('home.statusDown')}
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
      <Card title={t('home.statusTitle')}>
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
      <Card title={t('home.statusTitle')}>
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
    <Card title={t('home.statusTitle')}>
      <div className="stack">
        <ul className="status-list">
          <li>
            <span>{t('home.envLabel')}</span>
            <strong>{t(`env.${data.env}`)}</strong>
          </li>
          <li>
            <span>{t('home.database')}</span>
            <StatusText status={data.checks.database} />
          </li>
          <li>
            <span>{t('home.storage')}</span>
            <StatusText status={data.checks.storage} />
          </li>
        </ul>
        <p className="muted">{t('home.migrations', { count: data.migrations })}</p>
        <Alert tone={data.ok ? 'success' : 'warning'}>
          {t(data.ok ? 'home.allGood' : 'home.someDown')}
        </Alert>
      </div>
    </Card>
  );
}

export function HomePage() {
  return (
    <>
      <div className="page-intro">
        <h1>{t('app.tagline')}</h1>
        <p>{t('home.intro')}</p>
      </div>
      <StatusCard />
      <p>
        <a href="/design" onClick={onLinkClick} className="row">
          {t('home.designLink')}
          <IconNext />
        </a>
      </p>
    </>
  );
}
