import { t } from '@nasaq/i18n';
import { Alert, Button, Spinner } from '@nasaq/ui';
import { useEffect, type ReactNode } from 'react';
import { here, navigate } from '../router';
import { useSession } from './SessionProvider';

/**
 * The pages of an account: shown once the session is known. A visitor, or one whose session
 * ended, goes to sign in and comes back here after.
 */
export function SignedIn({ children }: { children: ReactNode }) {
  const { state, retry } = useSession();
  const signedOut = state.status === 'signedOut';

  useEffect(() => {
    if (signedOut) navigate(`/sign-in?next=${encodeURIComponent(here())}`, { replace: true });
  }, [signedOut]);

  if (state.status === 'signedIn') return <>{children}</>;
  if (state.status === 'offline') {
    return (
      <Alert
        tone="danger"
        action={
          <Button variant="secondary" onClick={retry}>
            {t('common.retry')}
          </Button>
        }
      >
        {t('auth.errors.network')}
      </Alert>
    );
  }
  return <Spinner label={t('common.loading')} />;
}
