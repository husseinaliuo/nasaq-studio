import { t } from '@nasaq/i18n';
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

const dates = new Intl.DateTimeFormat('ar-IQ', { dateStyle: 'medium', timeStyle: 'short' });
export const when = (iso: string) => dates.format(new Date(iso));
