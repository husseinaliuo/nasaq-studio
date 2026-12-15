import { t, type MessageKey } from '@nasaq/i18n';
import { Alert, Button, Card, TextField } from '@nasaq/ui';
import { useEffect, useState, type FormEvent } from 'react';
import {
  currentUser,
  deleteAccount,
  requestCode,
  signOut,
  signOutEverywhere,
  verifyCode,
  type AuthUser,
} from '../auth';

const KNOWN = new Set([
  'INVALID_PHONE',
  'TOO_MANY_REQUESTS',
  'SEND_FAILED',
  'WRONG_CODE',
  'CODE_EXPIRED',
  'TOO_MANY_GUESSES',
  'ACCOUNT_SUSPENDED',
  'NOT_CONFIGURED',
  'network',
]);
const message = (code: string) =>
  t(`auth.errors.${KNOWN.has(code) ? code : 'server'}` as MessageKey);

/** Phone sign-in: the number, then the 6-digit code. Signed in: sign out or delete the account. */
export function SignInPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [phone, setPhone] = useState('');
  const [shownPhone, setShownPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void currentUser().then((r) => r.ok && setUser(r.data.user));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const send = (event?: FormEvent) => {
    event?.preventDefault();
    void run(async () => {
      const r = await requestCode(phone);
      if (!r.ok) return setError(message(r.code));
      setShownPhone(r.data.phone);
      setCode('');
    });
  };

  const verify = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const r = await verifyCode(phone, code);
      if (!r.ok) return setError(message(r.code));
      setUser(r.data.user);
    });
  };

  if (user) {
    return (
      <Card>
        <h1>{t('account.title')}</h1>
        {notice && <Alert tone="success">{notice}</Alert>}
        <p>{t('auth.welcome', { phone: user.phone })}</p>
        <div className="stack">
          <Button
            variant="secondary"
            onClick={() =>
              void run(async () => {
                await signOut();
                setUser(null);
              })
            }
          >
            {t('auth.signOut')}
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void run(async () => {
                await signOutEverywhere();
                setUser(null);
              })
            }
          >
            {t('auth.signOutEverywhere')}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (!window.confirm(t('auth.deleteConfirm'))) return;
              void run(async () => {
                const r = await deleteAccount();
                if (!r.ok) return setError(message(r.code));
                setUser(null);
                setNotice(t('auth.deleted'));
              });
            }}
          >
            {t('auth.deleteAccount')}
          </Button>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
      </Card>
    );
  }

  return (
    <Card>
      <h1>{t('auth.title')}</h1>
      {notice && <Alert tone="success">{notice}</Alert>}
      {shownPhone === null ? (
        <form onSubmit={send} className="stack" noValidate>
          <p>{t('auth.intro')}</p>
          <TextField
            label={t('auth.phoneLabel')}
            hint={t('auth.phoneHint')}
            ltr
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            error={error ?? undefined}
          />
          <Button type="submit" loading={busy} fullWidth>
            {t('auth.sendCode')}
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="stack" noValidate>
          <p>{t('auth.codeSent', { phone: shownPhone })}</p>
          <TextField
            label={t('auth.codeLabel')}
            ltr
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={error ?? undefined}
          />
          <Button type="submit" loading={busy} fullWidth>
            {t('auth.signIn')}
          </Button>
          <Button type="button" variant="ghost" onClick={() => send()} disabled={busy}>
            {t('auth.resend')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setShownPhone(null);
              setError(null);
            }}
          >
            {t('auth.changePhone')}
          </Button>
        </form>
      )}
    </Card>
  );
}
