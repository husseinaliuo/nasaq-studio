import { isActiveGeneration, type GenerationStatus, type GenerationView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import {
  Alert,
  Button,
  cx,
  IconCheck,
  IconDownload,
  IconFlag,
  IconShare,
  Spinner,
} from '@nasaq/ui';
import { useEffect, useRef, useState } from 'react';
import { shapeLabel } from '../make/ShapePicker';
import { VideoPlayer } from '../make/VideoPlayer';
import { navigate, onLinkClick } from '../router';
import { api, projectErrorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

/** How often the page asks where the video is, while it is being made. */
export const POLL_MS = 4000;

const STEPS = ['queued', 'image', 'video', 'saving'] as const;

type Load =
  | { status: 'loading' }
  | { status: 'ready'; generation: GenerationView }
  | { status: 'error'; message: string };

/** One video: its progress while it is made, then the video itself to watch and keep. */
export function VideoPage({ id }: { id: string }) {
  const { expire, refreshCredits } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const wasActive = useRef(false);

  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const r = await api.generations.get(id);
      if (!live) return;
      if (r.ok) {
        const g = r.data.generation;
        setLoad({ status: 'ready', generation: g });
        if (isActiveGeneration(g.status)) {
          wasActive.current = true;
          timer = setTimeout(() => void ask(), POLL_MS);
        } else if (wasActive.current) {
          // Done or failed while watching: the held credits were charged or given back.
          wasActive.current = false;
          refreshCredits();
        }
      } else if (r.code === 'SIGNED_OUT') {
        expire();
      } else {
        setLoad({ status: 'error', message: projectErrorMessage(r.code) });
      }
    };
    void ask();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [attempt, expire, id, refreshCredits]);

  if (load.status === 'loading') return <Spinner label={t('generation.loading')} />;
  if (load.status === 'error') {
    return (
      <Alert
        tone="danger"
        action={
          <Button
            variant="secondary"
            onClick={() => {
              setLoad({ status: 'loading' });
              setAttempt((a) => a + 1);
            }}
          >
            {t('generation.retry')}
          </Button>
        }
      >
        {load.message}
      </Alert>
    );
  }

  const g = load.generation;
  const back = (
    <a href={`/project/${g.projectId}`} onClick={onLinkClick} className="text-link">
      {t('generation.backToScript')}
    </a>
  );

  if (g.removed) {
    return (
      <div className="stack">
        <h1>{t('generation.title')}</h1>
        <Alert tone="warning">{t('generation.removed')}</Alert>
        {back}
      </div>
    );
  }

  if (g.status === 'done' && g.videoUrl) {
    const urls = g.partUrls ?? [g.videoUrl];
    return (
      <>
        <h1>{t('generation.done')}</h1>
        <VideoPlayer urls={urls} aspectRatio={g.aspectRatio} />
        <Keep id={g.id} urls={urls} />
        <ul className="chips" aria-label={t('web.videoFacts')}>
          <li className="chip chip--static">{t('generation.aiMade')}</li>
          <li className="chip chip--static">{shapeLabel(g.aspectRatio)}</li>
          <li className="chip chip--static">{t('start.dialect')}</li>
        </ul>
        <p className="muted">{t('generation.charged', { count: g.credits })}</p>
        <div className="row">
          {back}
          <a href={`/report/${g.id}`} onClick={onLinkClick} className="text-link text-link--quiet">
            <IconFlag />
            {t('generation.report')}
          </a>
        </div>
      </>
    );
  }

  if (g.status === 'failed') {
    return (
      <div className="stack">
        <h1>{t('generation.title')}</h1>
        <Alert tone="danger">{t(`generation.failed.${g.failure ?? 'internal'}`)}</Alert>
        <p>{t('generation.refunded', { count: g.credits })}</p>
        <Button onClick={() => navigate(`/project/${g.projectId}`)}>
          {t('generation.backToScript')}
        </Button>
      </div>
    );
  }

  const now = (STEPS as readonly GenerationStatus[]).indexOf(g.status);
  return (
    <div className="stack stack--loose">
      <h1>{t('generation.title')}</h1>
      <ol className="steps" aria-live="polite">
        {STEPS.map((step, i) => {
          const state = i < now ? 'done' : i === now ? 'now' : 'next';
          return (
            <li key={step} className={cx('step', `step--${state}`)}>
              <span className="step__dot" aria-hidden="true">
                {state === 'done' && <IconCheck />}
                {state === 'now' && <Spinner size="sm" />}
              </span>
              <span>{t(`generation.steps.${step}`)}</span>
              <span className="nasaq-visually-hidden">{t(`generation.stepState.${state}`)}</span>
            </li>
          );
        })}
      </ol>
      <p className="muted">{t('generation.working')}</p>
      <p className="muted">{t('generation.held', { count: g.credits })}</p>
      {back}
    </div>
  );
}

/**
 * Keeping the video: a download of the MP4 (each part, for a long one), and on phones that can
 * share files, the share sheet with the file itself.
 */
function Keep({ id, urls }: { id: string; urls: string[] }) {
  const [sharing, setSharing] = useState(false);
  const [failed, setFailed] = useState(false);
  const canShare = useCanShareFiles();

  async function share() {
    setSharing(true);
    setFailed(false);
    try {
      const res = await fetch(urls[0]!);
      if (!res.ok) throw new Error(String(res.status));
      const file = new File([await res.blob()], `utu-${id}.mp4`, { type: 'video/mp4' });
      await navigator.share({ files: [file] });
    } catch (err) {
      // Closing the share sheet is not a failure.
      if (!(err instanceof DOMException && err.name === 'AbortError')) setFailed(true);
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="stack">
      <div className="row">
        {urls.map((url, i) => (
          <a
            key={url}
            href={url}
            download={urls.length > 1 ? `utu-${id}-${i + 1}.mp4` : `utu-${id}.mp4`}
            className="button-link"
          >
            <IconDownload />
            {urls.length > 1 ? t('web.downloadPart', { n: i + 1 }) : t('web.download')}
          </a>
        ))}
        {canShare && (
          <Button
            variant="secondary"
            icon={<IconShare />}
            loading={sharing}
            onClick={() => void share()}
          >
            {sharing ? t('generation.sharing') : t('generation.share')}
          </Button>
        )}
      </div>
      {failed && <Alert tone="danger">{t('generation.shareFailed')}</Alert>}
    </div>
  );
}

/** Whether this browser can hand a video file to the phone's share sheet. */
function useCanShareFiles() {
  const [can] = useState(() => {
    if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
      return false;
    }
    try {
      return navigator.canShare({ files: [new File([], 'x.mp4', { type: 'video/mp4' })] });
    } catch {
      return false;
    }
  });
  return can;
}
