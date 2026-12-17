import type { AspectRatio } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button } from '@nasaq/ui';
import { useState } from 'react';

/** Width over height: 9:16 is 0.5625. */
export const ratioNumber = (ratio: AspectRatio = '9:16') => {
  const [w, h] = ratio.split(':').map(Number) as [number, number];
  return w / h;
};

/**
 * The finished video in a rounded frame of its own shape, with the browser's own controls
 * (they work with the keyboard and a screen reader, and have full screen). A tall video is
 * kept short enough that its controls stay on the screen. A long video whose parts could not
 * be joined comes as several files: they play one after another.
 */
export function VideoPlayer({ urls, aspectRatio }: { urls: string[]; aspectRatio: AspectRatio }) {
  const [part, setPart] = useState(0);
  const [shape, setShape] = useState(() => ratioNumber(aspectRatio));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const src = urls[part] ?? urls[0]!;

  if (failed) {
    return (
      <Alert
        tone="danger"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setFailed(false);
              setAttempt((a) => a + 1);
            }}
          >
            {t('player.retry')}
          </Button>
        }
      >
        {t('player.error')}
      </Alert>
    );
  }

  return (
    <figure className="player">
      <div
        className="player__frame"
        // A tall video stays within the screen's height: never more than 70% of it.
        style={{ aspectRatio: String(shape), maxInlineSize: `calc(70dvh * ${shape})` }}
      >
        <video
          key={`${src}#${attempt}`}
          src={src}
          controls
          playsInline
          autoPlay={part > 0}
          preload="metadata"
          aria-label={t('generation.title')}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth && v.videoHeight) setShape(v.videoWidth / v.videoHeight);
          }}
          // The next part plays at once; after the last, the first is ready to play again.
          onEnded={() => {
            if (urls.length > 1) setPart(part < urls.length - 1 ? part + 1 : 0);
          }}
          onError={() => setFailed(true)}
        />
      </div>
      {urls.length > 1 && (
        <figcaption className="muted" aria-live="polite">
          {t('player.part', { n: part + 1, total: urls.length })}
        </figcaption>
      )}
    </figure>
  );
}
