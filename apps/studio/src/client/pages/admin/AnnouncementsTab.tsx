import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_BODY_MAX,
  ANNOUNCEMENT_KINDS,
  ANNOUNCEMENT_TITLE_MAX,
  PUSH_SCREENS,
  normalizeIraqiMobile,
  phoneInputValue,
  type AdminAnnouncement,
  type AnnouncementAudience,
  type AnnouncementKind,
  type AnnouncementReach,
  type PushScreen,
} from '@nasaq/api';
import { hasMessage, t } from '@nasaq/i18n';
import { Alert, Button, Card, Spinner, TextArea, TextField, cx } from '@nasaq/ui';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { admin } from '../../admin';
import { Failed, when } from './Failed';
import { useCall, type CallState } from './useCall';

/*
 * Notifications to the users' phones (owner, 16 Dec 2026). A notice goes to everyone with
 * notifications on; an offer only to the accounts that turned offers on in the app. The panel
 * shows how many phones a message reaches and asks once more, naming it, before it goes.
 */

type Field = 'title' | 'body' | 'phone';
type Outcome = { tone: 'info' | 'success' | 'warning' | 'danger'; text: string };

const REACH_WAIT_MS = 300;

/** What the server's refusal means here: its own words when it has them. */
const problemText = (code: string) => {
  const key = `admin.announce.errors.${code}`;
  if (code === 'network') return t('errors.network');
  return hasMessage(key) ? t(key) : t('errors.server');
};

const outcomeOf = (a: AdminAnnouncement): Outcome => {
  if (a.status === 'failed') return { tone: 'danger', text: t('admin.announce.failed') };
  // The same message sent again while the first send still goes out (its answer was lost).
  if (a.status === 'sending') return { tone: 'info', text: t('admin.announce.stillSending') };
  const counts = { accepted: a.accepted, phones: a.phones };
  return a.failed > 0
    ? { tone: 'warning', text: t('admin.announce.sentSome', counts) }
    : { tone: 'success', text: t('admin.announce.sent', counts) };
};

export function AnnouncementsTab() {
  const [kind, setKind] = useState<AnnouncementKind>('notice');
  const [audience, setAudience] = useState<AnnouncementAudience>('all');
  const [phone, setPhone] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [screen, setScreen] = useState<PushScreen>('home');
  // A new id for each new message: sending one twice (a retry after a lost answer) sends it once.
  const [id, setId] = useState(() => crypto.randomUUID());
  const [touched, setTouched] = useState<Record<Field, boolean>>({
    title: false,
    body: false,
    phone: false,
  });
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const history = useCall(admin.announcements, 'announcements');

  const number = audience === 'user' ? normalizeIraqiMobile(phone) : null;
  const errors: Record<Field, string | undefined> = {
    title: title.trim() ? undefined : t('admin.announce.needTitle'),
    body: body.trim() ? undefined : t('admin.announce.needBody'),
    phone: audience !== 'user' || number ? undefined : t('admin.announce.needPhone'),
  };
  const shown = (field: Field) => (touched[field] ? errors[field] : undefined);

  // How many phones it would reach, asked again a moment after the audience changes.
  const target =
    audience === 'user' ? (number ? `${kind}:user:${number}` : null) : `${kind}:${audience}`;
  const [reach, setReach] = useState<
    { target: string; reach: AnnouncementReach } | { target: string; problem: string } | null
  >(null);
  useEffect(() => {
    if (!target) return;
    let live = true;
    const timer = setTimeout(() => {
      void admin.reach({ kind, audience, ...(number ? { phone: number } : {}) }).then((r) => {
        if (!live) return;
        setReach(r.ok ? { target, reach: r.data.reach } : { target, problem: problemText(r.code) });
      });
    }, REACH_WAIT_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [target, kind, audience, number]);
  const answered = reach && reach.target === target ? reach : undefined;
  const known = answered && 'reach' in answered ? answered.reach : undefined;
  const problem = answered && 'problem' in answered ? answered.problem : undefined;

  // Anything changed is a new message, with a new id; the question asked before is dropped.
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setId(crypto.randomUUID());
      setConfirming(false);
      setOutcome(null);
    };

  const ask = (event: FormEvent) => {
    event.preventDefault();
    setTouched({ title: true, body: true, phone: true });
    if (errors.title || errors.body || errors.phone || !known?.phones) return;
    setConfirming(true);
  };

  const send = async () => {
    setSending(true);
    const r = await admin.announce({
      id,
      kind,
      audience,
      ...(number ? { phone: number } : {}),
      title: title.trim(),
      body: body.trim(),
      screen,
    });
    setSending(false);
    setConfirming(false);
    if (!r.ok) {
      setOutcome({ tone: 'danger', text: problemText(r.code) });
      return;
    }
    setOutcome(outcomeOf(r.data.announcement));
    history.reload();
    if (r.data.announcement.status !== 'failed') {
      setTitle('');
      setBody('');
      setTouched({ title: false, body: false, phone: false });
      setId(crypto.randomUUID());
    }
  };

  return (
    <div className="announce">
      <Card>
        <form className="stack announce__form" onSubmit={ask} noValidate>
          <p className="muted">{t('admin.announce.intro')}</p>
          <Choices
            legend={t('admin.announce.kind')}
            name="kind"
            value={kind}
            options={ANNOUNCEMENT_KINDS.map((k) => ({
              value: k,
              label: t(`admin.announce.kinds.${k}`),
              hint: t(`admin.announce.kindHints.${k}`),
            }))}
            onChange={edit(setKind)}
            disabled={sending}
          />
          <Choices
            legend={t('admin.announce.audience')}
            name="audience"
            value={audience}
            options={ANNOUNCEMENT_AUDIENCES.map((a) => ({
              value: a,
              label: t(`admin.announce.audiences.${a}`),
            }))}
            onChange={edit(setAudience)}
            disabled={sending}
          />
          {audience === 'user' && (
            <TextField
              label={t('admin.announce.phone')}
              placeholder={t('admin.announce.phoneHint')}
              inputMode="tel"
              autoComplete="off"
              ltr
              value={phone}
              error={shown('phone')}
              disabled={sending}
              onBlur={() => setTouched((x) => ({ ...x, phone: true }))}
              onChange={(e) => edit(setPhone)(phoneInputValue(e.target.value))}
            />
          )}
          <TextField
            label={t('admin.announce.title')}
            hint={t('admin.announce.count', { count: title.length, max: ANNOUNCEMENT_TITLE_MAX })}
            maxLength={ANNOUNCEMENT_TITLE_MAX}
            value={title}
            error={shown('title')}
            disabled={sending}
            onBlur={() => setTouched((x) => ({ ...x, title: true }))}
            onChange={(e) => edit(setTitle)(e.target.value)}
          />
          <TextArea
            label={t('admin.announce.body')}
            hint={t('admin.announce.count', { count: body.length, max: ANNOUNCEMENT_BODY_MAX })}
            maxLength={ANNOUNCEMENT_BODY_MAX}
            value={body}
            error={shown('body')}
            disabled={sending}
            onBlur={() => setTouched((x) => ({ ...x, body: true }))}
            onChange={(e) => edit(setBody)(e.target.value)}
          />
          <Choices
            legend={t('admin.announce.screen')}
            name="screen"
            value={screen}
            options={PUSH_SCREENS.map((s) => ({
              value: s,
              label: t(`admin.announce.screens.${s}`),
            }))}
            onChange={edit(setScreen)}
            disabled={sending}
          />

          <p className="announce__reach" aria-live="polite">
            {!target
              ? null
              : !answered
                ? t('admin.announce.reachLoading')
                : !known
                  ? problem
                  : known.phones === 0
                    ? t('admin.announce.reachNone')
                    : t('admin.announce.reach', { phones: known.phones, accounts: known.accounts })}
            {kind === 'offer' && audience !== 'self' && known && (
              <span className="muted"> {t('admin.announce.reachOffers')}</span>
            )}
          </p>

          {confirming ? (
            <div className="announce__confirm" role="group" aria-label={t('admin.announce.send')}>
              <p>
                {t('admin.announce.confirm', { title: title.trim(), phones: known?.phones ?? 0 })}
              </p>
              <div className="row">
                <Button variant="primary" loading={sending} onClick={() => void send()}>
                  {t('admin.announce.confirmSend')}
                </Button>
                <Button variant="ghost" disabled={sending} onClick={() => setConfirming(false)}>
                  {t('admin.announce.back')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="row">
              <Button type="submit" variant="primary" disabled={!known?.phones}>
                {t('admin.announce.send')}
              </Button>
            </div>
          )}
          {outcome && <Alert tone={outcome.tone}>{outcome.text}</Alert>}
        </form>
      </Card>

      <div className="stack announce__side">
        <Card title={t('admin.announce.preview')}>
          <Preview title={title.trim()} body={body.trim()} />
        </Card>
        <Card title={t('admin.announce.history')}>
          <History state={history.state} reload={history.reload} />
        </Card>
      </div>
    </div>
  );
}

function Choices<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  disabled,
}: {
  legend: string;
  name: string;
  value: T;
  options: { value: T; label: string; hint?: string }[];
  onChange: (value: T) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="choices" disabled={disabled}>
      <legend>{legend}</legend>
      <div className="choices__list">
        {options.map((o) => (
          <label key={o.value} className={cx('choice', o.value === value && 'choice--on')}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
            />
            <span className="choice__text">
              <span>{o.label}</span>
              {o.hint && <span className="choice__hint">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** About how it looks on a phone's lock screen. Only a picture: the fields hold the words. */
function Preview({ title, body }: { title: string; body: string }) {
  return (
    <div className="push-preview" aria-hidden="true">
      <div className="push-preview__head">
        <img src="/favicon.svg" alt="" width={20} height={20} />
        <span>{t('app.name')}</span>
        <span className="push-preview__when">{t('admin.announce.previewNow')}</span>
      </div>
      <p className="push-preview__title">{title || t('admin.announce.title')}</p>
      <p className="push-preview__body">{body || t('admin.announce.body')}</p>
    </div>
  );
}

function History({
  state,
  reload,
}: {
  state: CallState<{ announcements: AdminAnnouncement[] }>;
  reload: () => void;
}): ReactNode {
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  const list = state.data.announcements;
  if (list.length === 0) return <p className="muted">{t('admin.announce.historyEmpty')}</p>;
  return (
    <ul className="admin-list">
      {list.map((a) => (
        <li key={a.id} className="stack announce__item">
          <div className="admin-list__row">
            <strong>{a.title}</strong>
            <span className={cx('announce__status', `announce__status--${a.status}`)}>
              {t(`admin.announce.status.${a.status}`)}
            </span>
          </div>
          <p className="admin-prompt">{a.body}</p>
          <p className="muted">
            {[
              t(`admin.announce.kinds.${a.kind}`),
              a.audience === 'user'
                ? t('admin.announce.to.user', { phone: a.targetPhone ?? '' })
                : t(`admin.announce.to.${a.audience}`),
              t('admin.announce.historyReach', { accepted: a.accepted, phones: a.phones }),
              t('admin.announce.historyBy', { who: a.senderPhone, when: when(a.createdAt) }),
            ].join(' · ')}
          </p>
        </li>
      ))}
    </ul>
  );
}
