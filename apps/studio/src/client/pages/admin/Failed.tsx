import { formatDateTime, t } from '@nasaq/i18n';
import { Alert, Button } from '@nasaq/ui';

export function Failed({ network, retry }: { network: boolean; retry: () => void }) {
  return (
    <Alert
      tone="danger"
      action={
        <Button variant="secondary" onClick={retry}>
          {t('common.retry')}
        </Button>
      }
    >
      {network ? t('errors.network') : t('errors.server')}
    </Alert>
  );
}

/** In Baghdad time and with western digits, as everywhere else (packages/i18n). */
export const when = (iso: string) => formatDateTime(new Date(iso));
