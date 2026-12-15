import { t } from '@nasaq/i18n';
import { Button, Card, Spinner, TextField } from '@nasaq/ui';
import { useState, type FormEvent } from 'react';
import { admin } from '../../admin';
import { AccountControl } from './AccountControl';
import { GrantCredits } from './GrantCredits';
import { Failed, when } from './Failed';
import { useCall } from './useCall';

export function UsersTab({ canSuspend, canGrant }: { canSuspend: boolean; canGrant: boolean }) {
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { state, reload } = useCall(() => admin.users(search), `users:${search}`);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setOpen(null);
    setSearch(typed.trim());
  };

  return (
    <div className="section">
      <form className="row admin-search" onSubmit={submit}>
        <TextField
          label={t('admin.users.searchLabel')}
          placeholder={t('admin.users.searchHint')}
          inputMode="numeric"
          ltr
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
        <Button type="submit" variant="secondary">
          {t('admin.users.search')}
        </Button>
      </form>
      {state.kind === 'loading' && <Spinner />}
      {state.kind === 'error' && <Failed network={state.network} retry={reload} />}
      {state.kind === 'ready' &&
        (state.data.users.length === 0 ? (
          <p className="muted">{t('admin.users.empty')}</p>
        ) : (
          <Card>
            <ul className="admin-list">
              {state.data.users.map((u) => (
                <li key={u.id}>
                  <div className="admin-list__row">
                    <span dir="ltr">{u.phone}</span>
                    <span className="muted">
                      {t('admin.users.balance', { count: u.balance })}
                      {u.status !== 'active' ? ` · ${t('admin.users.suspended')}` : ''}
                    </span>
                    <Button
                      variant="ghost"
                      aria-expanded={open === u.id}
                      onClick={() => setOpen(open === u.id ? null : u.id)}
                    >
                      {open === u.id ? t('admin.users.close') : t('admin.users.open')}
                    </Button>
                  </div>
                  {open === u.id && (
                    <UserDetail
                      id={u.id}
                      canSuspend={canSuspend}
                      canGrant={canGrant}
                      onChanged={reload}
                    />
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ))}
    </div>
  );
}

function UserDetail({
  id,
  canSuspend,
  canGrant,
  onChanged,
}: {
  id: string;
  canSuspend: boolean;
  canGrant: boolean;
  onChanged: () => void;
}) {
  const [version, setVersion] = useState(0);
  const { state, reload } = useCall(() => admin.user(id), `${id}:${version}`);
  if (state.kind === 'loading') return <Spinner />;
  if (state.kind === 'error') return <Failed network={state.network} retry={reload} />;
  const u = state.data.user;
  return (
    <div className="stack admin-detail">
      <p>{t('admin.users.projects', { count: u.projects })}</p>
      {canSuspend && u.role === 'user' && (
        <AccountControl
          userId={u.id}
          status={u.status === 'suspended' ? 'suspended' : 'active'}
          onChanged={() => {
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      )}
      {canGrant && (
        <GrantCredits
          userId={u.id}
          onChanged={() => {
            setVersion((v) => v + 1);
            onChanged();
          }}
        />
      )}
      <h4>{t('admin.users.history')}</h4>
      {u.history.length === 0 ? (
        <p className="muted">{t('admin.users.noHistory')}</p>
      ) : (
        <ul className="status-list">
          {u.history.map((h, i) => (
            <li key={i}>
              <span dir="ltr" className="admin-mono">
                {h.reason}
              </span>
              <span dir="ltr" className="admin-number">
                {h.delta > 0 ? `+${h.delta}` : h.delta} → {h.balanceAfter}
              </span>
              <span className="muted">{when(h.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
      <h4>{t('admin.users.videos')}</h4>
      {u.generations.length === 0 ? (
        <p className="muted">{t('admin.users.noVideos')}</p>
      ) : (
        <ul className="status-list">
          {u.generations.map((g) => (
            <li key={g.id}>
              <span>{t(`admin.videoStatus.${g.status}`)}</span>
              <span className="admin-number">{t('admin.users.balance', { count: g.credits })}</span>
              <span className="muted">{when(g.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
