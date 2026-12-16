import { t } from '@nasaq/i18n';
import { Spinner } from '@nasaq/ui';
import { Suspense, lazy } from 'react';
import { DesignPage } from './pages/DesignPage';
import { HelpPage } from './pages/HelpPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SignInPage } from './pages/SignInPage';
import { onLinkClick, usePathname } from './router';

// The team's panel and its charts load only when /admin is opened, never for other visitors.
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));

function Page({ pathname }: { pathname: string }) {
  switch (pathname) {
    case '/':
      return <HomePage />;
    case '/admin':
      return (
        <Suspense fallback={<Spinner />}>
          <AdminPage />
        </Suspense>
      );
    case '/design':
      return <DesignPage />;
    case '/help':
      return <HelpPage />;
    case '/sign-in':
      return <SignInPage />;
    default:
      return <NotFoundPage />;
  }
}

export function App() {
  const pathname = usePathname();
  const wide = pathname === '/admin';
  return (
    <>
      <header className="app-header">
        <div className={wide ? 'app-header__bar app-header__bar--wide' : 'app-header__bar'}>
          <a href="/" onClick={onLinkClick} className="app-header__name">
            <img src="/favicon.svg" alt="" width={28} height={28} className="app-header__mark" />
            {t('app.name')}
          </a>
          <nav className="app-header__nav">
            <a href="/help" onClick={onLinkClick} className="app-header__link">
              {t('help.title')}
            </a>
            <a href="/sign-in" onClick={onLinkClick} className="app-header__link">
              {t('account.title')}
            </a>
          </nav>
        </div>
      </header>
      <main className={wide ? 'page page--wide' : 'page'}>
        <Page pathname={pathname} />
      </main>
    </>
  );
}
