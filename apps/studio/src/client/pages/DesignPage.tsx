import { formatNumber, t, type MessageKey } from '@nasaq/i18n';
import { Alert, Button, Card, IconBack, IconNext, Skeleton, Spinner, TextField } from '@nasaq/ui';

const swatches = [
  { name: 'design.swatches.primary', token: '--color-accent' },
  { name: 'design.swatches.primaryStrong', token: '--color-accent-strong' },
  { name: 'design.swatches.paper', token: '--color-paper' },
  { name: 'design.swatches.surface', token: '--color-surface' },
  { name: 'design.swatches.surfaceRaised', token: '--color-surface-raised' },
  { name: 'design.swatches.text', token: '--color-ink' },
  { name: 'design.swatches.textMuted', token: '--color-ink-muted' },
  { name: 'design.swatches.border', token: '--color-border' },
  { name: 'design.swatches.success', token: '--color-success' },
  { name: 'design.swatches.warning', token: '--color-warning' },
  { name: 'design.swatches.danger', token: '--color-danger' },
] satisfies Array<{ name: MessageKey; token: string }>;

const spaceSteps = [
  { token: '--space-1', px: 4 },
  { token: '--space-2', px: 8 },
  { token: '--space-3', px: 12 },
  { token: '--space-4', px: 16 },
  { token: '--space-5', px: 24 },
  { token: '--space-6', px: 32 },
  { token: '--space-7', px: 48 },
  { token: '--space-8', px: 64 },
];

export function DesignPage() {
  return (
    <>
      <div className="page-intro">
        <h1>{t('design.title')}</h1>
        <p>{t('design.intro')}</p>
      </div>

      <section className="section" aria-labelledby="colors">
        <h2 id="colors">{t('design.colors')}</h2>
        <ul className="swatches">
          {swatches.map(({ name, token }) => (
            <li key={token} className="swatch">
              <span className="swatch__chip" style={{ background: `var(${token})` }} />
              <span>{t(name)}</span>
              <code dir="ltr" className="muted">
                {token}
              </code>
            </li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="type">
        <h2 id="type">{t('design.typography')}</h2>
        <div className="type-samples">
          <p className="type-display">{t('design.typeSamples.display')}</p>
          <p className="type-heading">{t('design.typeSamples.heading')}</p>
          <p>{t('design.typeSamples.body')}</p>
          <p>{t('design.typeSamples.mixed')}</p>
          <p className="type-small">{t('design.typeSamples.small')}</p>
        </div>
      </section>

      <section className="section" aria-labelledby="space">
        <h2 id="space">{t('design.spacing')}</h2>
        <p className="muted">{t('design.spacingHint')}</p>
        <ul className="space-scale">
          {spaceSteps.map(({ token, px }) => (
            <li key={token}>
              <span>{formatNumber(px)}</span>
              <span className="space-scale__bar" style={{ inlineSize: `var(${token})` }} />
            </li>
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="components">
        <h2 id="components">{t('design.components')}</h2>

        <div className="stack">
          <h3>{t('design.buttons')}</h3>
          <div className="row">
            <Button>{t('design.buttonSamples.primary')}</Button>
            <Button variant="secondary">{t('design.buttonSamples.secondary')}</Button>
            <Button variant="ghost">{t('design.buttonSamples.ghost')}</Button>
            <Button variant="danger">{t('design.buttonSamples.danger')}</Button>
            <Button loading>{t('design.buttonSamples.loading')}</Button>
          </div>
        </div>

        <div className="stack">
          <h3>{t('design.fields')}</h3>
          <TextField
            label={t('design.fieldSamples.ideaLabel')}
            hint={t('design.fieldSamples.ideaHint')}
            placeholder={t('design.fieldSamples.ideaPlaceholder')}
          />
          <TextField
            label={t('design.fieldSamples.phoneLabel')}
            hint={t('design.fieldSamples.phoneHint')}
            error={t('design.fieldSamples.phoneError')}
            defaultValue="0790"
            inputMode="tel"
            autoComplete="tel"
            ltr
          />
        </div>

        <div className="stack">
          <h3>{t('design.alerts')}</h3>
          <Alert tone="info">{t('design.alertSamples.info')}</Alert>
          <Alert tone="success">{t('design.alertSamples.success')}</Alert>
          <Alert tone="warning">{t('design.alertSamples.warning')}</Alert>
          <Alert tone="danger">{t('design.alertSamples.danger')}</Alert>
        </div>

        <div className="stack">
          <h3>{t('design.cards')}</h3>
          <Card
            title={t('design.cardSample.title')}
            footer={<Button>{t('design.buttonSamples.primary')}</Button>}
          >
            <p>{t('design.cardSample.body')}</p>
          </Card>
        </div>

        <div className="stack">
          <h3>{t('design.loaders')}</h3>
          <Spinner label={t('common.loading')} />
          <Skeleton inlineSize="80%" />
          <Skeleton inlineSize="60%" />
        </div>

        <div className="stack">
          <h3>{t('design.icons')}</h3>
          <p className="muted">{t('design.iconsHint')}</p>
          <div className="icon-row">
            <span>
              <IconBack />
              {t('common.back')}
            </span>
            <span>
              {t('common.next')}
              <IconNext />
            </span>
          </div>
        </div>
      </section>
    </>
  );
}
