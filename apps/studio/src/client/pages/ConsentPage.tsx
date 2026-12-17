import { AI_CONSENT_VERSION } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Card, Spinner } from '@nasaq/ui';
import { useEffect, useState } from 'react';
import { navigate, safeNext, useSearchParams } from '../router';
import { api, errorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';
import { ConsentDetails } from './SignInPage';

type Load = { status: 'loading' } | { status: 'ready'; granted: boolean } | { status: 'error' };

/**
 * What goes to the AI providers, and to whom (plan section 10). Asked before a scenario is
 * sent when the account has not agreed yet; from the account page it also takes it back.
 */
export function ConsentPage() {
  const { expire } = useSession();
  const next = useSearchParams().get('next');
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void api.consents.get().then((r) => {
      if (!live) return;
      if (r.ok) setLoad({ status: 'ready', granted: r.data.aiProcessing.granted });
      else if (r.code === 'SIGNED_OUT') expire();
      else setLoad({ status: 'error' });
    });
    return () => {
      live = false;
    };
  }, [attempt, expire]);

  const back = () => navigate(next ? safeNext(next) : '/account');

  async function change(agree: boolean) {
    setBusy(true);
    setError(null);
    const r = agree
      ? await api.consents.agreeToAi(AI_CONSENT_VERSION)
      : await api.consents.withdrawAi();
    setBusy(false);
    if (r.ok) {
      setLoad({ status: 'ready', granted: r.data.aiProcessing.granted });
      if (agree) back();
    } else if (r.code === 'SIGNED_OUT') {
      expire();
    } else {
      setError(errorMessage(r.code));
    }
  }

  const granted = load.status === 'ready' && load.granted;
  return (
    <>
      <div className="page-intro">
        <h1>{t('consent.heading')}</h1>
        <p>{t('consent.intro')}</p>
      </div>
      <Card>
        <ConsentDetails />
      </Card>
      {load.status === 'loading' && <Spinner label={t('consent.loading')} />}
      {load.status === 'error' && (
        <Alert
          tone="danger"
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setLoad({ status: 'loading' });
                setAttempt((a) => a + 1);
              }}
            >
              {t('consent.retry')}
            </Button>
          }
        >
          {errorMessage('network')}
        </Alert>
      )}
      {granted && <Alert tone="success">{t('consent.granted')}</Alert>}
      {error && <Alert tone="danger">{error}</Alert>}
      {load.status === 'ready' &&
        (granted ? (
          <Button variant="secondary" loading={busy} onClick={() => void change(false)}>
            {t('consent.withdraw')}
          </Button>
        ) : (
          <div className="stack">
            <Button loading={busy} onClick={() => void change(true)} fullWidth>
              {t('consent.agree')}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={back}>
              {t('consent.notNow')}
            </Button>
          </div>
        ))}
    </>
  );
}
