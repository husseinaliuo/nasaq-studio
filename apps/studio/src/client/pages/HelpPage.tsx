import { HELP_QUESTIONS, SUPPORT_EMAIL, supportMailto } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Card } from '@nasaq/ui';

/** Common questions and the team's email. Open to everyone, so it can be the stores' support page. */
export function HelpPage() {
  return (
    <div className="stack">
      <h1>{t('help.heading')}</h1>
      <Card>
        <dl className="stack help-list">
          {HELP_QUESTIONS.map((q) => (
            <div key={q}>
              <dt>{t(`help.questions.${q}.q`)}</dt>
              <dd>{t(`help.questions.${q}.a`)}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title={t('help.contactTitle')}>
        <p>{t('help.contactBody')}</p>
        <p>
          <a href={supportMailto(t('help.mailSubject'))}>
            {t('help.email', { email: SUPPORT_EMAIL })}
          </a>
        </p>
      </Card>
    </div>
  );
}
