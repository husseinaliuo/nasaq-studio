import { t } from '@nasaq/i18n';
import { cx, IconHelp, IconHome, IconPlus, IconUser, Spinner } from '@nasaq/ui';
import { Suspense, lazy, type ReactNode } from 'react';
import { AccountPage } from './pages/AccountPage';
import { ConsentPage } from './pages/ConsentPage';
import { DesignPage } from './pages/DesignPage';
import { HelpPage } from './pages/HelpPage';
import { HomePage } from './pages/HomePage';
import { NewPage } from './pages/NewPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProjectPage } from './pages/ProjectPage';
import { ReportPage } from './pages/ReportPage';
import { SignInPage } from './pages/SignInPage';
import { StatusPage } from './pages/StatusPage';
import { VideoPage } from './pages/VideoPage';
import { matchRoute, onLinkClick, usePathname, type Route } from './router';
import { SessionProvider, useSession } from './session/SessionProvider';
import { SignedIn } from './session/SignedIn';

// The team's panel and its charts load only when /admin is opened, never for other visitors.
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'home':
      return <HomePage />;
    case 'new':
      return (
        <SignedIn>
          <NewPage />
        </SignedIn>
      );
    case 'project':
      return (
        <SignedIn>
          <ProjectPage id={route.id} />
        </SignedIn>
      );
    case 'video':
      return (
        <SignedIn>
          <VideoPage id={route.id} />
        </SignedIn>
      );
    case 'report':
      return (
        <SignedIn>
          <ReportPage id={route.id} />
        </SignedIn>
      );
    case 'consent':
      return (
        <SignedIn>
          <ConsentPage />
        </SignedIn>
      );
    case 'account':
      return (
        <SignedIn>
          <AccountPage />
        </SignedIn>
      );
    case 'sign-in':
      return <SignInPage />;
    case 'help':
      return <HelpPage />;
    case 'status':
      return <StatusPage />;
    case 'design':
      return <DesignPage />;
    case 'admin':
      return (
        <Suspense fallback={<Spinner />}>
          <AdminPage />
        </Suspense>
      );
    default:
      return <NotFoundPage />;
  }
}

export function App() {
  return (
    <SessionProvider>
      <Shell />
    </SessionProvider>
  );
}

/**
 * The frame of every page: the header with Utu's mark, and the main places. On a computer
 * they sit in the header; on a phone, in a bar at the bottom like the app's, with "Create" in
 * the middle. The team's panel is wide and has no bar.
 */
function Shell() {
  const pathname = usePathname();
  const route = matchRoute(pathname);
  const { state, credits } = useSession();
  const wide = route.page === 'admin';
  const signedIn = state.status === 'signedIn';
  const places: { href: string; label: string; icon: ReactNode; on: boolean }[] = [
    { href: '/', label: t('tabs.home'), icon: <IconHome />, on: route.page === 'home' },
    { href: '/help', label: t('help.title'), icon: <IconHelp />, on: route.page === 'help' },
    {
      href: '/account',
      label: signedIn ? t('tabs.account') : t('web.signInLink'),
      icon: <IconUser />,
      on: route.page === 'account' || route.page === 'sign-in',
    },
  ];
  const create = (
    <a
      href="/new"
      onClick={onLinkClick}
      className="create-link"
      aria-current={route.page === 'new' ? 'page' : undefined}
    >
      <IconPlus />
      {t('tabs.create')}
    </a>
  );

  return (
    <>
      <header className="app-header">
        <div className={cx('app-header__bar', wide && 'app-header__bar--wide')}>
          <a href="/" onClick={onLinkClick} className="app-header__name">
            <img src="/favicon.svg" alt="" width={28} height={28} className="app-header__mark" />
            {t('app.name')}
          </a>
          {signedIn && credits && (
            <span className="balance-chip">
              {t('credits.balanceValue', { count: credits.balance })}
            </span>
          )}
          <nav className="app-header__nav" aria-label={t('tabs.nav')}>
            {places.map((p) => (
              <a
                key={p.href}
                href={p.href}
                onClick={onLinkClick}
                className="app-header__link"
                aria-current={p.on ? 'page' : undefined}
              >
                {p.label}
              </a>
            ))}
            {create}
          </nav>
        </div>
      </header>
      <main className={cx('page', wide && 'page--wide', !wide && 'page--with-bar')}>
        <Page key={pathname} route={route} />
      </main>
      {!wide && (
        <nav className="tab-bar" aria-label={t('tabs.nav')}>
          {places.slice(0, 1).map((p) => (
            <TabLink key={p.href} {...p} />
          ))}
          {create}
          {places.slice(2).map((p) => (
            <TabLink key={p.href} {...p} />
          ))}
        </nav>
      )}
    </>
  );
}

function TabLink({
  href,
  label,
  icon,
  on,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  on: boolean;
}) {
  return (
    <a
      href={href}
      onClick={onLinkClick}
      className="tab-bar__link"
      aria-current={on ? 'page' : undefined}
    >
      {icon}
      <span>{label}</span>
    </a>
  );
}
