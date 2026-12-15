import type { AccountStatus } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, TextField } from '@nasaq/ui';
import { useState, type FormEvent } from 'react';
import { admin } from '../../admin';

/**
 * Stops an account or lets it back in. The reason is required, because it is the record; the
 * second press confirms.
 */
export function AccountControl({
  userId,
  status,
  onChanged,
}: {
  userId: string;
  status: AccountStatus;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next: AccountStatus = status === 'active' ? 'suspended' : 'active';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) return setError(t('admin.account.needReason'));
    setBusy(true);
    setError(null);
    const r = await admin.setStatus(userId, next, reason.trim());
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      setReason('');
      onChanged();
    } else if (r.status === 409) setError(t('admin.account.staff'));
    else setError(r.code === 'network' ? t('errors.network') : t('errors.server'));
  };

  if (!open) {
    return (
      <div className="row">
        <Button
          variant={next === 'suspended' ? 'danger' : 'secondary'}
          onClick={() => setOpen(true)}
        >
          {next === 'suspended' ? t('admin.account.suspend') : t('admin.account.reinstate')}
        </Button>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={(e) => void submit(e)}>
      {next === 'suspended' && <p className="muted">{t('admin.account.suspendHint')}</p>}
      <TextField
        label={t('admin.account.reasonLabel')}
        placeholder={t('admin.account.reasonHint')}
        maxLength={300}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="row">
        <Button type="submit" variant={next === 'suspended' ? 'danger' : 'primary'} loading={busy}>
          {next === 'suspended'
            ? t('admin.account.confirmSuspend')
            : t('admin.account.confirmReinstate')}
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
