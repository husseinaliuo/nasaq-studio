import { t } from '@nasaq/i18n';
import { DesignPage } from './pages/DesignPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { SignInPage } from './pages/SignInPage';
import { onLinkClick, usePathname } from './router';

function Page({ pathname }: { pathname: string }) {
  switch (pathname) {
    case '/':
      return <HomePage />;
    case '/design':
      return <DesignPage />;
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
        <div className="nasaq-brick-band" aria-hidden="true" />
        <div className="app-header__bar">
          <a href="/" onClick={onLinkClick} className="app-header__name">
            {t('app.name')}
          </a>
          <a href="/sign-in" onClick={onLinkClick} className="app-header__link">
            {t('auth.title')}
          </a>
        </div>
      </header>
      <main className="page">
        <Page pathname={pathname} />
      </main>
    </>
  );
}
