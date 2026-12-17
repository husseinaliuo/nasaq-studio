import { t, type MessageKey } from '@nasaq/i18n';
import { cx, IconNext } from '@nasaq/ui';
import { useEffect, useRef, useState } from 'react';
// The same clips and first frames as the phone app's home screen: one copy, shared.
import coffeePicture from '../../../../mobile/assets/templates/coffee.jpg';
import coffeeClip from '../../../../mobile/assets/templates/coffee.mp4';
import greetingPicture from '../../../../mobile/assets/templates/greeting.jpg';
import greetingClip from '../../../../mobile/assets/templates/greeting.mp4';
import lessonPicture from '../../../../mobile/assets/templates/lesson.jpg';
import lessonClip from '../../../../mobile/assets/templates/lesson.mp4';
import restaurantPicture from '../../../../mobile/assets/templates/restaurant.jpg';
import restaurantClip from '../../../../mobile/assets/templates/restaurant.mp4';

type Category = 'reels' | 'ads' | 'edu' | 'events';
export type TemplateId = 'restaurant' | 'coffee' | 'lesson' | 'greeting';

/**
 * The ready templates. "Try" puts its scenario in the box, to edit. Each card plays its clip,
 * muted and looping, over the whole card: a few seconds of a real video made from that
 * template's scenario. Its picture is the clip's first frame, shown until the clip plays.
 */
const TEMPLATES: { id: TemplateId; category: Category; picture: string; clip: string }[] = [
  { id: 'restaurant', category: 'ads', picture: restaurantPicture, clip: restaurantClip },
  { id: 'coffee', category: 'reels', picture: coffeePicture, clip: coffeeClip },
  { id: 'lesson', category: 'edu', picture: lessonPicture, clip: lessonClip },
  { id: 'greeting', category: 'events', picture: greetingPicture, clip: greetingClip },
];
const FILTERS = ['all', 'reels', 'ads', 'edu', 'events'] as const;

export const templateText = (id: TemplateId) => t(`homeTemplates.items.${id}.text`);

export function Templates({ onTry }: { onTry: (id: TemplateId) => void }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const shown = TEMPLATES.filter((x) => filter === 'all' || x.category === filter);
  const moving = useMoving();
  return (
    <section className="section" aria-labelledby="templates-title">
      <div className="section__top">
        <h2 id="templates-title">{t('start.templatesTitle')}</h2>
        <span className="muted">{t('start.templatesCount', { count: TEMPLATES.length })}</span>
      </div>
      <div className="chips" role="group" aria-label={t('start.filters')}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={cx('chip', filter === f && 'chip--on')}
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {t(`homeTemplates.categories.${f}`)}
          </button>
        ))}
      </div>
      <ul className="templates">
        {shown.map((x) => (
          <li key={x.id}>
            <TemplateCard {...x} moving={moving} onTry={() => onTry(x.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function TemplateCard({
  id,
  category,
  picture,
  clip,
  moving,
  onTry,
}: {
  id: TemplateId;
  category: Category;
  picture: string;
  clip: string;
  moving: boolean;
  onTry: () => void;
}) {
  const key = (k: 'name' | 'length') => `homeTemplates.items.${id}.${k}` as MessageKey;
  const name = t(key('name'));
  return (
    <button
      type="button"
      className="template"
      aria-label={t('start.tryLabel', { name })}
      onClick={onTry}
    >
      <span className="template__thumb">
        <img src={picture} alt="" loading="lazy" decoding="async" className="template__fill" />
        {moving && <TemplateClip clip={clip} picture={picture} />}
        <span className="template__length" dir="ltr">
          {t(key('length'))}
        </span>
      </span>
      <span className="template__text">
        <span className="template__name">{name}</span>
        <span className="template__meta">
          {t('homeTemplates.meta', { category: t(`homeTemplates.categories.${category}`) })}
        </span>
        <span className="template__try">
          {t('start.try')}
          <IconNext />
        </span>
      </span>
    </button>
  );
}

/**
 * A template's clip, over its picture: muted and looping, never a control of its own, so a
 * press still goes to the card. It plays only while the card is on the screen, and shows once
 * its first frame is ready, so the card never flashes.
 */
function TemplateClip({ clip, picture }: { clip: string; picture: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = video.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) void el.play().catch(() => undefined);
      else el.pause();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  return (
    <video
      ref={video}
      src={clip}
      poster={picture}
      muted
      loop
      playsInline
      preload="none"
      aria-hidden="true"
      tabIndex={-1}
      onPlaying={() => setReady(true)}
      className={cx('template__fill', !ready && 'template__fill--waiting')}
    />
  );
}

/** Clips move only when the browser does not ask for less motion. */
function useMoving() {
  const [calm, setCalm] = useState(() => reduceMotion()?.matches ?? false);
  useEffect(() => {
    const query = reduceMotion();
    if (!query) return;
    const change = () => setCalm(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  return !calm;
}

const reduceMotion = () =>
  typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
