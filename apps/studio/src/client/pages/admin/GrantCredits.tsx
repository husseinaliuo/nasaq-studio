import { GRANT_MAX_CREDITS } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, TextField } from '@nasaq/ui';
import { useState, type FormEvent } from 'react';
import { admin } from '../../admin';

/** Adds credits to an account by hand. The reason is required, because it is the record. */
export function GrantCredits({ userId, onChanged }: { userId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const n = Number(amount.trim());
    if (!Number.isInteger(n) || n < 1 || n > GRANT_MAX_CREDITS) {
      return setError(t('admin.grant.needAmount', { max: GRANT_MAX_CREDITS }));
    }
    if (!reason.trim()) return setError(t('admin.grant.needReason'));
    setBusy(true);
    setError(null);
    const r = await admin.grantCredits(userId, n, reason.trim());
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      setAmount('');
      setReason('');
      setDone(t('admin.grant.done', { count: r.data.balance }));
      onChanged();
    } else setError(r.code === 'network' ? t('errors.network') : t('errors.server'));
  };

  if (!open) {
    return (
      <div className="stack">
        {done && <Alert tone="success">{done}</Alert>}
        <div className="row">
          <Button variant="secondary" onClick={() => setOpen(true)}>
            {t('admin.grant.open')}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      <TextField
        label={t('admin.grant.amountLabel')}
        inputMode="numeric"
        ltr
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <TextField
        label={t('admin.grant.reasonLabel')}
        placeholder={t('admin.grant.reasonHint')}
        maxLength={300}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="row">
        <Button type="submit" variant="primary" loading={busy}>
          {t('admin.grant.confirm')}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
