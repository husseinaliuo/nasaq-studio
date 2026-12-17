import type { Result } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Card, IconNext } from '@nasaq/ui';
import { useState } from 'react';
import { onLinkClick } from '../router';
import { errorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

/**
 * The account: the number it signed in with, what goes to the AI providers, help, and signing
 * out or deleting the account. Once the session ends, the guard takes the page to sign-in.
 */
export function AccountPage() {
  const { state, signOut, signOutEverywhere, deleteAccount } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (state.status !== 'signedIn') return null;

  async function run(action: () => Promise<Result<unknown> | void>) {
    setBusy(true);
    setError(null);
    const r = await action();
    setBusy(false);
    if (r && !r.ok) setError(errorMessage(r.code));
  }

  return (
    <>
      <h1>{t('account.title')}</h1>
      <Card title={t('account.phoneLabel')}>
        <p dir="ltr" className="account__phone">
          {state.user.phone}
        </p>
      </Card>
      <ul className="rows">
        <li>
          <a href="/consent" onClick={onLinkClick} className="link-row">
            <span className="link-row__text">
              <span className="link-row__label">{t('account.privacyTitle')}</span>
              <span className="link-row__meta">{t('account.aiConsent')}</span>
            </span>
            <IconNext />
          </a>
        </li>
        <li>
          <a href="/help" onClick={onLinkClick} className="link-row">
            <span className="link-row__text">
              <span className="link-row__label">{t('account.helpTitle')}</span>
              <span className="link-row__meta">{t('account.help')}</span>
            </span>
            <IconNext />
          </a>
        </li>
      </ul>
      <Card title={t('account.sessionsTitle')}>
        <div className="stack">
          <Button variant="secondary" disabled={busy} onClick={() => void run(signOut)}>
            {t('auth.signOut')}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void run(signOutEverywhere)}>
            {t('auth.signOutEverywhere')}
          </Button>
        </div>
      </Card>
      <Card title={t('account.dangerTitle')}>
        <div className="stack">
          <p>{t('account.dangerBody')}</p>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t('auth.deleteConfirm'))) void run(deleteAccount);
            }}
          >
            {t('auth.deleteAccount')}
          </Button>
        </div>
      </Card>
      {error && <Alert tone="danger">{error}</Alert>}
    </>
  );
}
