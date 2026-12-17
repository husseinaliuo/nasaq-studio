import { REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, cx, TextArea } from '@nasaq/ui';
import { useId, useRef, useState } from 'react';
import { onLinkClick } from '../router';
import { api, projectErrorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

/** Reports one video (plan section 10): pick why, add a note if they like, and send. */
export function ReportPage({ id }: { id: string }) {
  const { expire } = useSession();
  const group = useId();
  const reasons = useRef<HTMLFieldSetElement>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const back = (
    <a href={`/video/${id}`} onClick={onLinkClick} className="text-link">
      {t('report.back')}
    </a>
  );

  if (sent) {
    return (
      <div className="stack">
        <h1>{t('report.title')}</h1>
        <Alert tone="success">{t('report.sent')}</Alert>
        {back}
      </div>
    );
  }

  async function send() {
    if (sending) return;
    if (!reason) {
      setError(t('report.pickReason'));
      reasons.current?.querySelector('input')?.focus();
      return;
    }
    setSending(true);
    setError(null);
    const r = await api.generations.report(id, reason, note.trim() || undefined);
    setSending(false);
    if (r.ok) setSent(true);
    else if (r.code === 'SIGNED_OUT') expire();
    else setError(projectErrorMessage(r.code));
  }

  return (
    <form
      className="stack stack--loose"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      noValidate
    >
      <div className="page-intro">
        <h1>{t('report.heading')}</h1>
        <p>{t('report.intro')}</p>
      </div>
      <fieldset className="choice-list" ref={reasons}>
        <legend className="nasaq-visually-hidden">{t('report.heading')}</legend>
        {REPORT_REASONS.map((option) => (
          <label key={option} className={cx('choice', option === reason && 'choice--on')}>
            <input
              type="radio"
              name={group}
              checked={option === reason}
              onChange={() => {
                setReason(option);
                setError(null);
              }}
            />
            <span className="choice__text">{t(`report.reasons.${option}`)}</span>
          </label>
        ))}
      </fieldset>
      <TextArea
        label={t('report.noteLabel')}
        hint={t('report.noteHint')}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={REPORT_NOTE_MAX}
      />
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" variant="danger" loading={sending} fullWidth>
        {t('report.send')}
      </Button>
      {back}
    </form>
  );
}
