import { STAFF_CAN, type StaffRole } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Card, Spinner } from '@nasaq/ui';
import { useEffect, useState } from 'react';
import { admin } from '../admin';
import { onLinkClick } from '../router';
import { AnnouncementsTab } from './admin/AnnouncementsTab';
import { AuditTab } from './admin/AuditTab';
import { JobsTab } from './admin/JobsTab';
import { OverviewTab } from './admin/OverviewTab';
import { ReportsTab } from './admin/ReportsTab';
import { SecurityTab } from './admin/SecurityTab';
import { UsersTab } from './admin/UsersTab';

type Tab = 'overview' | 'reports' | 'users' | 'jobs' | 'announce' | 'audit' | 'security';

const allowed = (role: StaffRole): Tab[] => [
  'overview',
  ...((STAFF_CAN.reports as readonly StaffRole[]).includes(role) ? (['reports'] as const) : []),
  ...((STAFF_CAN.accounts as readonly StaffRole[]).includes(role) ? (['users'] as const) : []),
  ...((STAFF_CAN.jobs as readonly StaffRole[]).includes(role) ? (['jobs'] as const) : []),
  ...((STAFF_CAN.announce as readonly StaffRole[]).includes(role) ? (['announce'] as const) : []),
  ...((STAFF_CAN.audit as readonly StaffRole[]).includes(role) ? (['audit'] as const) : []),
  ...((STAFF_CAN.security as readonly StaffRole[]).includes(role) ? (['security'] as const) : []),
];

type Load =
  | { kind: 'loading' }
  | { kind: 'signedOut' }
  | { kind: 'forbidden' }
  | { kind: 'error'; network: boolean }
  | { kind: 'ready'; role: StaffRole };

/** The team's panel (task 1.8): what each role may see, as the server allows it. */
export function AdminPage() {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>('overview');

  useEffect(() => {
    let live = true;
    void admin.me().then((r) => {
      if (!live) return;
      if (r.ok) setLoad({ kind: 'ready', role: r.data.role });
      else if (r.status === 401) setLoad({ kind: 'signedOut' });
      else if (r.status === 403) setLoad({ kind: 'forbidden' });
      else setLoad({ kind: 'error', network: r.code === 'network' });
    });
    return () => {
      live = false;
    };
  }, [attempt]);

  if (load.kind === 'loading') return <Spinner />;
  if (load.kind === 'signedOut') {
    return (
      <Card title={t('admin.title')}>
        <div className="stack">
          <p>{t('admin.signedOut')}</p>
          <a href={`/sign-in?next=${encodeURIComponent('/admin')}`} onClick={onLinkClick}>
            {t('admin.signIn')}
          </a>
        </div>
      </Card>
    );
  }
  if (load.kind === 'forbidden') return <Alert tone="warning">{t('admin.forbidden')}</Alert>;
  if (load.kind === 'error') {
    return (
      <Alert
        tone="danger"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setLoad({ kind: 'loading' });
              setAttempt((a) => a + 1);
            }}
          >
            {t('common.retry')}
          </Button>
        }
      >
        {load.network ? t('errors.network') : t('errors.server')}
      </Alert>
    );
  }

  const tabs = allowed(load.role);
  const canSuspend = (STAFF_CAN.suspend as readonly StaffRole[]).includes(load.role);
  const canGrant = (STAFF_CAN.credits as readonly StaffRole[]).includes(load.role);
  return (
    <div className="admin">
      <div className="page-intro">
        <h1>{t('admin.title')}</h1>
        <p className="muted">{t('admin.role', { role: t(`admin.roles.${load.role}`) })}</p>
      </div>
      <nav className="admin-tabs" aria-label={t('admin.title')}>
        {tabs.map((id) => (
          <button
            key={id}
            type="button"
            className="admin-tab"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => setTab(id)}
          >
            {t(`admin.tabs.${id}`)}
          </button>
        ))}
      </nav>
      {tab === 'overview' && <OverviewTab />}
      {tab === 'reports' && <ReportsTab canSuspend={canSuspend} />}
      {tab === 'users' && <UsersTab canSuspend={canSuspend} canGrant={canGrant} />}
      {tab === 'jobs' && <JobsTab />}
      {tab === 'announce' && <AnnouncementsTab />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'security' && <SecurityTab />}
    </div>
  );
}
