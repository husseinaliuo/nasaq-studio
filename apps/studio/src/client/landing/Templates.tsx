import { t, type MessageKey } from '@nasaq/i18n';
import { cx } from '@nasaq/ui';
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
 * The app's ready templates. Each card plays a few seconds of a real video made from that
 * template's scenario, muted and looping. Its picture is the clip's first frame.
 */
export const TEMPLATES: { id: TemplateId; category: Category; picture: string; clip: string }[] = [
  { id: 'restaurant', category: 'ads', picture: restaurantPicture, clip: restaurantClip },
  { id: 'coffee', category: 'reels', picture: coffeePicture, clip: coffeeClip },
  { id: 'lesson', category: 'edu', picture: lessonPicture, clip: lessonClip },
  { id: 'greeting', category: 'events', picture: greetingPicture, clip: greetingClip },
];

export function Templates() {
  const moving = useMoving();
  return (
    <ul className="templates">
      {TEMPLATES.map((x) => (
        <li key={x.id}>
          <TemplateCard {...x} moving={moving} />
        </li>
      ))}
    </ul>
  );
}

function TemplateCard({
  id,
  category,
  picture,
  clip,
  moving,
}: {
  id: TemplateId;
  category: Category;
  picture: string;
  clip: string;
  moving: boolean;
}) {
  const key = (k: 'name' | 'length') => `homeTemplates.items.${id}.${k}` as MessageKey;
  return (
    <figure className="template">
      <div className="template__thumb">
        <Clip clip={clip} picture={picture} moving={moving} />
        <span className="template__length" dir="ltr">
          {t(key('length'))}
        </span>
      </div>
      <figcaption className="template__text">
        <span className="template__name">{t(key('name'))}</span>
        <span className="template__meta">
          {t('homeTemplates.meta', { category: t(`homeTemplates.categories.${category}`) })}
        </span>
      </figcaption>
    </figure>
  );
}

/**
 * A clip over its first frame. The clip plays only while it is on the screen, and shows once
 * its first frame is ready, so the picture never flashes. Those who ask for less motion see the
 * picture alone. `eager`: at the top of the page, so the picture loads at once.
 */
export function Clip({
  clip,
  picture,
  moving,
  eager = false,
}: {
  clip: string;
  picture: string;
  moving: boolean;
  eager?: boolean;
}) {
  return (
    <>
      <img
        src={picture}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        className="template__fill"
      />
      {moving && <Loop clip={clip} picture={picture} />}
    </>
  );
}

function Loop({ clip, picture }: { clip: string; picture: string }) {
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
export function useMoving() {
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
