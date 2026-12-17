import type { ProjectSummary } from '@nasaq/api';
import { formatDate, t } from '@nasaq/i18n';
import { Button, IconIdea, IconMovie, IconNext } from '@nasaq/ui';
import { useEffect, useRef, useState } from 'react';
import { readDraft, saveDraft, pickShape, usePickedShape } from '../make/draft';
import { ShapePicker } from '../make/ShapePicker';
import { Templates, templateText, type TemplateId } from '../make/Templates';
import { navigate, onLinkClick } from '../router';
import { api } from '../session/api';
import { useSession } from '../session/SessionProvider';

const IDEAS = ['one', 'two', 'three'] as const;
/** How many of the newest projects the home page shows. */
const RECENT = 3;

/**
 * Home, as in the app: a greeting, the box where they write the idea or the whole scenario,
 * the video's shape and "make the video", then ready Iraqi templates by kind. Anyone can look
 * and write; making the video asks a visitor to sign in first, and keeps what they wrote.
 */
export function HomePage() {
  const { state } = useSession();
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(readDraft);
  const [idea, setIdea] = useState(0);
  const shape = usePickedShape();
  const signedIn = state.status === 'signedIn';

  const change = (value: string) => {
    setText(value);
    saveDraft(value);
  };
  const make = () => {
    saveDraft(text);
    navigate(signedIn ? '/new' : `/sign-in?next=${encodeURIComponent('/new')}`);
  };
  const inspire = () => {
    change(t(`start.ideas.${IDEAS[idea % IDEAS.length]!}`));
    setIdea(idea + 1);
  };
  const tryTemplate = (id: TemplateId) => {
    change(templateText(id));
    window.scrollTo({ top: 0, behavior: 'smooth' });
    input.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <div className="page-intro">
        <h1>{t('start.greeting')}</h1>
        <p>{t('start.body')}</p>
      </div>

      <section className="hero" aria-label={t('start.make')}>
        <div className="hero__top">
          <label htmlFor="prompt" className="hero__label">
            {t('start.promptLabel')}
          </label>
          <button type="button" className="inspire" onClick={inspire}>
            <IconIdea />
            {t('start.inspire')}
          </button>
        </div>
        <textarea
          id="prompt"
          ref={input}
          className="hero__prompt"
          value={text}
          onChange={(e) => change(e.target.value)}
          placeholder={t('start.promptPlaceholder')}
          rows={4}
        />
        <ShapePicker value={shape} onChange={pickShape} legend={t('start.shapeTitle')} compact />
        <div className="hero__bottom">
          <span className="chip chip--static" title={t('start.dialectLabel')}>
            {t('start.dialect')}
          </span>
          <Button icon={<IconMovie />} onClick={make}>
            {t('start.make')}
          </Button>
        </div>
      </section>

      <Templates onTry={tryTemplate} />

      {signedIn && <Recent />}
    </>
  );
}

/** The newest projects, to carry on with one. Nothing shows until there is one. */
function Recent() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  useEffect(() => {
    let live = true;
    void api.projects.list().then((r) => {
      if (live && r.ok) setProjects(r.data.projects.slice(0, RECENT));
    });
    return () => {
      live = false;
    };
  }, []);
  if (projects.length === 0) return null;
  return (
    <section className="section" aria-labelledby="recent-title">
      <h2 id="recent-title">{t('start.recentTitle')}</h2>
      <ul className="rows">
        {projects.map((p) => (
          <li key={p.id}>
            <a href={`/project/${p.id}`} onClick={onLinkClick} className="link-row">
              <span className="link-row__text">
                <span className="link-row__label">{p.title ?? p.idea}</span>
                <span className="link-row__meta">
                  {t('library.row', {
                    status: t(`library.status.${p.status}`),
                    date: formatDate(new Date(p.createdAt)),
                  })}
                </span>
              </span>
              <IconNext />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
