import { t } from '@nasaq/i18n';
import { Alert } from '@nasaq/ui';
import { onLinkClick } from '../router';

export function NotFoundPage() {
  return (
    <Alert
      tone="warning"
      action={
        <a href="/" onClick={onLinkClick}>
          {t('errors.notFoundAction')}
        </a>
      }
    >
      {t('errors.notFound')}
    </Alert>
  );
}
