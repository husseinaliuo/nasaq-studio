import { t } from '@nasaq/i18n';
import { AdminPage } from './pages/AdminPage';
import { DesignPage } from './pages/DesignPage';
import { HelpPage } from './pages/HelpPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SignInPage } from './pages/SignInPage';
import { onLinkClick, usePathname } from './router';

function Page({ pathname }: { pathname: string }) {
  switch (pathname) {
    case '/':
      return <HomePage />;
    case '/admin':
      return <AdminPage />;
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
  return (
    <>
      <header className="app-header">
        <div className="app-header__bar">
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
      <main className="page">
        <Page pathname={pathname} />
      </main>
    </>
  );
}
