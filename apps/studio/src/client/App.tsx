import { t } from '@nasaq/i18n';
import { DesignPage } from './pages/DesignPage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { onLinkClick, usePathname } from './router';

function Page({ pathname }: { pathname: string }) {
  switch (pathname) {
    case '/':
      return <HomePage />;
    case '/design':
      return <DesignPage />;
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
        </div>
      </header>
      <main className="page">
        <Page pathname={pathname} />
      </main>
    </>
  );
}
