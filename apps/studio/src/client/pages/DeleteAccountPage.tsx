import { t } from '@nasaq/i18n';
import { Alert, Button, Card, Spinner } from '@nasaq/ui';
import { useState } from 'react';
import { onLinkClick } from '../router';
import { errorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

/** After signing in, back to this page. */
export const SIGN_IN_TO_DELETE = `/sign-in?next=${encodeURIComponent('/delete-account')}`;

/**
 * Deleting the account without the app: Google Play asks for a web page that does it. The user
 * signs in with their number, then deletes the account after a confirmation. Linked from the
 * footer only.
 */
export function DeleteAccountPage() {
  const { state, retry, signOut, deleteAccount } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleted, setDeleted] = useState(false);

  async function remove() {
    if (!window.confirm(t('auth.deleteConfirm'))) return;
    setBusy(true);
    setError(null);
    const r = await deleteAccount();
    setBusy(false);
    if (r.ok) setDeleted(true);
    else setError(errorMessage(r.code));
  }

  async function leave() {
    setBusy(true);
    setError(null);
    await signOut();
    setBusy(false);
  }

  let body;
  if (deleted) {
    body = (
      <>
        <Alert tone="success">{t('auth.deleted')}</Alert>
        <a href="/" onClick={onLinkClick} className="text-link">
          {t('errors.notFoundAction')}
        </a>
      </>
    );
  } else if (state.status === 'loading') {
    body = <Spinner label={t('common.loading')} />;
  } else if (state.status === 'offline') {
    body = (
      <Alert
        tone="danger"
        action={
          <Button variant="secondary" onClick={retry}>
            {t('common.retry')}
          </Button>
        }
      >
        {t('auth.errors.network')}
      </Alert>
    );
  } else if (state.status === 'signedOut') {
    body = (
      <>
        <What />
        <p>{t('deleteAccount.signInFirst')}</p>
        <a href={SIGN_IN_TO_DELETE} onClick={onLinkClick} className="button-link">
          {t('deleteAccount.signIn')}
        </a>
      </>
    );
  } else {
    body = (
      <>
        <p>{t('start.signedInAs', { phone: state.user.phone })}</p>
        <What />
        <Button variant="danger" disabled={busy} onClick={() => void remove()}>
          {t('auth.deleteAccount')}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void leave()}>
          {t('deleteAccount.signOut')}
        </Button>
      </>
    );
  }

  return (
    <Card>
      <div className="stack">
        <h1>{t('deleteAccount.title')}</h1>
        {body}
        {error && <Alert tone="danger">{error}</Alert>}
      </div>
    </Card>
  );
}

/** What goes, and the one thing kept: as the stores ask, said before the account is deleted. */
function What() {
  return (
    <>
      <p>{t('deleteAccount.body')}</p>
      <p className="muted">{t('deleteAccount.kept')}</p>
      <p className="muted">{t('deleteAccount.inApp')}</p>
    </>
  );
}
