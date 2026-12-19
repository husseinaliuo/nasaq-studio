import { supportMailto } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { cx, Spinner } from '@nasaq/ui';
import { Suspense, lazy } from 'react';
import { DeleteAccountPage } from './pages/DeleteAccountPage';
import { DesignPage } from './pages/DesignPage';
import { HelpPage } from './pages/HelpPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SignInPage } from './pages/SignInPage';
import { StatusPage } from './pages/StatusPage';
import { matchRoute, onLinkClick, usePathname, type Route } from './router';
import { SessionProvider } from './session/SessionProvider';

// The team's panel and its charts load only when /admin is opened, never for other visitors.
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'home':
      return <HomePage />;
    // Only these two ask who is signed in: the rest of the site makes no call for it.
    case 'sign-in':
      return (
        <SessionProvider>
          <SignInPage />
        </SessionProvider>
      );
    case 'delete-account':
      return (
        <SessionProvider>
          <DeleteAccountPage />
        </SessionProvider>
      );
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

/**
 * The frame of every page: the header with Utu's mark and, on a computer, the parts of the
 * home page; the footer with help, deleting the account and the team's email. Home and the
 * team's panel are wide; the other pages are one column.
 */
export function App() {
  const pathname = usePathname();
  const route = matchRoute(pathname);
  const home = route.page === 'home';
  const wide = home || route.page === 'admin';
  // On home a part is a jump away; from another page, the link opens home at that part.
  const part = (id: string) => (home ? `#${id}` : `/#${id}`);
  const links = [
    { href: part('how'), label: t('landing.nav.how') },
    { href: part('templates'), label: t('landing.nav.templates') },
    { href: part('faq'), label: t('landing.nav.faq') },
    { href: '/help', label: t('help.title'), on: route.page === 'help' },
  ];

  return (
    <>
      <header className="app-header">
        <div className="app-header__bar">
          <a href="/" onClick={onLinkClick} className="app-header__name">
            <img src="/favicon.svg" alt="" width={28} height={28} className="app-header__mark" />
            {t('app.name')}
          </a>
          <nav className="app-header__nav" aria-label={t('tabs.nav')}>
            {links.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={onLinkClick}
                className="app-header__link"
                aria-current={link.on ? 'page' : undefined}
              >
                {link.label}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main className={cx('page', wide && 'page--wide', home && 'landing')}>
        <Page key={pathname} route={route} />
      </main>
      <footer className="site-footer">
        <div className="site-footer__bar">
          <p className="site-footer__by">{t('landing.footer.by')}</p>
          <nav className="site-footer__nav" aria-label={t('landing.footer.nav')}>
            <a href="/help" onClick={onLinkClick}>
              {t('help.title')}
            </a>
            <a href="/delete-account" onClick={onLinkClick}>
              {t('landing.footer.delete')}
            </a>
            <a href={supportMailto(t('help.mailSubject'))}>{t('landing.footer.contact')}</a>
          </nav>
        </div>
      </footer>
    </>
  );
}
