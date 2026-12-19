import { PRICING, VOICES, type HelpQuestion } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { cx, IconCheck } from '@nasaq/ui';
import { useEffect } from 'react';
import { Clip, Templates, TEMPLATES, useMoving } from '../landing/Templates';
import { onLinkClick } from '../router';

const STEPS = ['write', 'review', 'make'] as const;
const FEATURES = ['voice', 'characters', 'shapes', 'ads'] as const;
const SHAPES = ['tall', 'square', 'wide'] as const;
/** What the page answers; the help page has every question, and the team's email. */
const QUESTIONS = ['ads', 'credits', 'ai', 'delete'] as const satisfies readonly HelpQuestion[];
/** Not in the stores yet: each place says «قريباً» until the app is published. */
const STORES = ['apple', 'google'] as const;

/**
 * Home: what the app does, for those who will download it (owner, 17 Dec 2026). Videos are made
 * in the app only, so the site has no box to write in and asks no one to sign in.
 */
export function HomePage() {
  const moving = useMoving();
  const hero = TEMPLATES.find((x) => x.id === 'coffee')!;

  // Opened at /#faq, or from a link on another page: the part exists only once it is drawn.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (id) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero__text">
          <h1 id="hero-title">{t('landing.heroTitle')}</h1>
          <p className="hero__body">{t('landing.heroBody')}</p>
          <Stores />
          <a href="#how" className="text-link">
            {t('landing.howLink')}
          </a>
        </div>
        <div className="hero__phone">
          <Clip clip={hero.clip} picture={hero.picture} moving={moving} eager />
        </div>
      </section>

      <section id="how" className="landing-section" aria-labelledby="how-title">
        <h2 id="how-title">{t('landing.how.title')}</h2>
        <ol className="landing-grid landing-grid--three">
          {STEPS.map((step, i) => (
            <li key={step} className="landing-card">
              <span className="landing-card__number" aria-hidden="true">
                {i + 1}
              </span>
              <h3>{t(`landing.how.${step}.title`)}</h3>
              <p>{t(`landing.how.${step}.body`)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="templates" className="landing-section" aria-labelledby="templates-title">
        <div className="landing-section__head">
          <h2 id="templates-title">{t('landing.templates.title')}</h2>
          <p>{t('landing.templates.body')}</p>
        </div>
        <Templates />
      </section>

      <section className="landing-section" aria-labelledby="features-title">
        <h2 id="features-title">{t('landing.features.title')}</h2>
        <ul className="landing-grid landing-grid--two">
          {FEATURES.map((feature) => (
            <li key={feature} className="landing-card">
              <h3>{t(`landing.features.${feature}.title`)}</h3>
              <p>{t(`landing.features.${feature}.body`, { count: VOICES.length })}</p>
              {feature === 'shapes' && <Shapes />}
            </li>
          ))}
        </ul>
      </section>

      <section className="landing-section" aria-labelledby="credits-title">
        <h2 id="credits-title">{t('landing.credits.title')}</h2>
        <div className="credits-card">
          <p className="credits-card__gift">
            <span className="credits-card__amount">
              {t('landing.credits.trial', { count: PRICING.trialCredits })}
            </span>
            <span>{t('landing.credits.trialNote')}</span>
          </p>
          <ul className="checks">
            <li>
              <IconCheck />
              <span>{t('credits.how.see')}</span>
            </li>
            <li>
              <IconCheck />
              <span>{t('credits.how.refund')}</span>
            </li>
          </ul>
        </div>
      </section>

      <section id="faq" className="landing-section" aria-labelledby="faq-title">
        <h2 id="faq-title">{t('landing.faq.title')}</h2>
        <div className="faq">
          {QUESTIONS.map((q) => (
            <details key={q}>
              <summary>{t(`help.questions.${q}.q`)}</summary>
              <p>{t(`help.questions.${q}.a`)}</p>
            </details>
          ))}
        </div>
        <a href="/help" onClick={onLinkClick} className="text-link">
          {t('landing.faq.all')}
        </a>
      </section>
    </>
  );
}

/** Where to download the app. Once it is published, each place becomes a link to its store. */
function Stores() {
  return (
    <ul className="stores" aria-label={t('landing.stores.label')}>
      {STORES.map((store) => (
        <li key={store} className="store">
          <span className="store__name">{t(`landing.stores.${store}.name`)}</span>
          <span className="store__soon">{t(`landing.stores.${store}.soon`)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The three shapes a video can have, each drawn to its size. */
function Shapes() {
  return (
    <ul className="shape-samples">
      {SHAPES.map((shape) => (
        <li key={shape} className="shape-sample">
          <span
            className={cx('shape-sample__frame', `shape-sample__frame--${shape}`)}
            aria-hidden="true"
          />
          <span>{t(`shapes.${shape}.name`)}</span>
          <span dir="ltr">{t(`shapes.${shape}.ratio`)}</span>
        </li>
      ))}
    </ul>
  );
}
