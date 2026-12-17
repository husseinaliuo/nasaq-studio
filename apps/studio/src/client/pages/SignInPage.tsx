import { CODE_LENGTH, normalizeIraqiMobile, phoneInputValue } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Card, TextField } from '@nasaq/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { navigate, onLinkClick, safeNext, usePathname, useSearchParams } from '../router';
import { api, errorMessage } from '../session/api';
import { useSession, type ExitReason } from '../session/SessionProvider';

/** Seconds before another code can be asked for. The server limits how often, too. */
export const RESEND_AFTER = 60;

const exitNotice: Record<ExitReason, () => string> = {
  deleted: () => t('auth.deleted'),
  signedOutEverywhere: () => t('auth.signedOutEverywhere'),
  expired: () => t('auth.sessionExpired'),
};

/**
 * Signing in, as in the app: the mobile number with the AI consent ticked, then the 6-digit
 * code. Afterwards the user is back where they were (?next=), for example making a video.
 */
export function SignInPage() {
  const { state, exitReason } = useSession();
  const next = safeNext(useSearchParams().get('next'));
  const here = usePathname();
  const [sent, setSent] = useState<{ phone: string; shown: string } | null>(null);
  const signedIn = state.status === 'signedIn';

  // Once signed in, on to where they were going: once, from this page only.
  useEffect(() => {
    if (!signedIn || here !== '/sign-in') return;
    navigate(next.startsWith('/sign-in') ? '/' : next, { replace: true });
  }, [signedIn, next, here]);

  return (
    <Card>
      <div className="stack">
        <h1>{sent ? t('auth.codeTitle') : t('auth.title')}</h1>
        {exitReason && !sent && <Alert tone="success">{exitNotice[exitReason]()}</Alert>}
        {sent ? (
          <CodeStep sent={sent} onChangePhone={() => setSent(null)} />
        ) : (
          <PhoneStep onSent={setSent} />
        )}
      </div>
    </Card>
  );
}

function PhoneStep({ onSent }: { onSent: (sent: { phone: string; shown: string }) => void }) {
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The AI consent (Apple rule 5.1.2(i)), asked here once, as in the app.
  const [agreed, setAgreed] = useState(false);
  const [agreeError, setAgreeError] = useState(false);
  const [details, setDetails] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Checked here first: no round trip, and no message spent on a typo.
    if (!normalizeIraqiMobile(phone)) return setError(t('auth.errors.INVALID_PHONE'));
    if (!agreed) return setAgreeError(true);
    setBusy(true);
    setError(null);
    const r = await api.auth.requestCode(phone);
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.code));
    onSent({ phone, shown: r.data.phone });
  }

  return (
    <form onSubmit={(e) => void send(e)} className="stack" noValidate>
      <p>{t('auth.intro')}</p>
      <TextField
        label={t('auth.phoneLabel')}
        hint={t('auth.phoneHint')}
        ltr
        inputMode="tel"
        autoComplete="tel"
        maxLength={16}
        value={phone}
        onChange={(e) => {
          setPhone(phoneInputValue(e.target.value));
          if (error) setError(null);
        }}
        error={error ?? undefined}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => {
            setAgreed(e.target.checked);
            setAgreeError(false);
          }}
          aria-invalid={agreeError || undefined}
        />
        <span>{t('auth.agreeLabel')}</span>
      </label>
      <button
        type="button"
        className="text-button"
        aria-expanded={details}
        onClick={() => setDetails((d) => !d)}
      >
        {details ? t('auth.agreeDetailsHide') : t('auth.agreeDetails')}
      </button>
      {details && <ConsentDetails />}
      {agreeError && <Alert tone="danger">{t('auth.agreeFirst')}</Alert>}
      <Button type="submit" loading={busy} fullWidth>
        {t('auth.sendCode')}
      </Button>
      <a href="/help" onClick={onLinkClick} className="text-link">
        {t('auth.needHelp')}
      </a>
    </form>
  );
}

function CodeStep({
  sent,
  onChangePhone,
}: {
  sent: { phone: string; shown: string };
  onChangePhone: () => void;
}) {
  const { verifyCode } = useSession();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [wait, setWait] = useState(RESEND_AFTER);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function submit(value = code) {
    if (busy || value.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    // The consent was ticked before the code was sent; it is kept with the sign-in.
    const r = await verifyCode(sent.phone, value, true);
    if (r.ok) return; // The page moves on by itself once the session is known.
    setBusy(false);
    setError(errorMessage(r.code));
    setCode('');
  }

  async function resend() {
    if (resending || wait > 0) return;
    setResending(true);
    setError(null);
    setNotice(null);
    const r = await api.auth.requestCode(sent.phone);
    setResending(false);
    if (!r.ok) return setError(errorMessage(r.code));
    setCode('');
    setWait(RESEND_AFTER);
    setNotice(t('auth.resent'));
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="stack"
      noValidate
    >
      <p>{t('auth.codeSent', { phone: sent.shown || sent.phone })}</p>
      <TextField
        label={t('auth.codeFieldLabel')}
        ltr
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        value={code}
        // The code goes in by itself once the sixth digit is typed.
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/gu, '').slice(0, CODE_LENGTH);
          setCode(digits);
          if (error) setError(null);
          if (digits.length === CODE_LENGTH) void submit(digits);
        }}
        disabled={busy}
        autoFocus
        error={error ?? undefined}
      />
      {notice && <Alert tone="success">{notice}</Alert>}
      <Button type="submit" loading={busy} disabled={code.length !== CODE_LENGTH} fullWidth>
        {t('auth.signIn')}
      </Button>
      {wait > 0 ? (
        <p className="muted">{t('auth.resendIn', { seconds: wait })}</p>
      ) : (
        <Button variant="secondary" loading={resending} onClick={() => void resend()}>
          {t('auth.resend')}
        </Button>
      )}
      <Button variant="ghost" onClick={onChangePhone} disabled={busy}>
        {t('auth.changePhone')}
      </Button>
    </form>
  );
}

/** What goes to the AI providers, and to whom: the same words as the consent page. */
export function ConsentDetails() {
  return (
    <div className="stack">
      <dl className="consent-list">
        {(['what', 'who', 'why', 'kept'] as const).map((part) => (
          <div key={part}>
            <dt>{t(`consent.${part}.title`)}</dt>
            <dd>{t(`consent.${part}.body`)}</dd>
          </div>
        ))}
      </dl>
      <p className="muted">{t('consent.later')}</p>
    </div>
  );
}
