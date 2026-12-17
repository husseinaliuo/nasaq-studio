import {
  FREE_TEXT_MAX,
  fushaIn,
  parseScript,
  type ProjectFailureCode,
  type ProjectView,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button, Spinner, TextArea } from '@nasaq/ui';
import { useEffect, useRef, useState } from 'react';
import { CharacterPhotos, type PhotosByName } from '../make/CharacterPhotos';
import { clearDraft, markResume, readDraft, saveDraft, takeResume } from '../make/draft';
import { navigate } from '../router';
import { api, projectErrorMessage } from '../session/api';
import { useSession } from '../session/SessionProvider';

type Writing = { status: 'idle' } | { status: 'writing' } | { status: 'error'; message: string };

/**
 * A new video, as in the app (the owner's decision, 16 Dec 2026: "يستقبل كلشي بلا حدود"): the
 * user writes the scenario in one box, in any shape and any length. The model reads it into
 * scenes, draws the people and gives them voices, and a name that matches a saved character
 * keeps that character's look. Under the box, the user may add a photo for anyone named in it.
 */
export function NewPage() {
  const { expire } = useSession();
  // What they wrote on the home page, or here before signing in or a reload.
  const [text, setText] = useState(readDraft);
  const [writing, setWriting] = useState<Writing>({ status: 'idle' });
  const [photos, setPhotos] = useState<PhotosByName>({});
  const busy = writing.status === 'writing';

  // Only to offer a photo for each name and a tip on fusha words: nothing here blocks.
  const script = parseScript(text, {
    placeWords: [t('script.placeWord')],
    maxPeople: Number.POSITIVE_INFINITY,
  });
  const tips = script.lines.flatMap((l) => {
    const fusha = fushaIn(l.line)[0];
    return fusha
      ? [
          t('script.row', {
            row: l.row,
            message: t('own.fushaHint', { word: fusha.instead, say: fusha.say }),
          }),
        ]
      : [];
  });

  function failed(result: { code: ProjectFailureCode; project?: ProjectView }) {
    if (result.code === 'SIGNED_OUT') return expire();
    if (result.code === 'CONSENT_REQUIRED') {
      // Nothing was sent to a model. Ask first; the page carries on when they come back.
      setWriting({ status: 'idle' });
      markResume();
      return navigate(`/consent?next=${encodeURIComponent('/new')}`);
    }
    const reason = result.project?.refusalReason;
    setWriting({
      status: 'error',
      message:
        result.code === 'SCENARIO_REFUSED' && reason
          ? t(`project.refusal.${reason}`)
          : projectErrorMessage(result.code),
    });
  }

  async function write() {
    if (busy) return;
    if (!text.trim()) {
      setWriting({ status: 'error', message: t('script.problems.SCRIPT_EMPTY') });
      return;
    }
    const given = script.names.flatMap((name) =>
      photos[name] ? [{ name, photoId: photos[name].id }] : [],
    );
    setWriting({ status: 'writing' });
    const result = await api.projects.writeText({
      text,
      ...(given.length ? { photos: given } : {}),
    });
    if (result.ok) {
      clearDraft();
      navigate(`/project/${result.data.project.id}`, { replace: true });
    } else {
      failed(result);
    }
  }

  // Back from the consent page having agreed: carry on with what they asked for.
  const writeRef = useRef(write);
  useEffect(() => {
    writeRef.current = write;
  });
  useEffect(() => {
    if (!takeResume()) return;
    void api.consents.get().then((r) => {
      if (r.ok && r.data.aiProcessing.granted) void writeRef.current();
    });
  }, []);

  return (
    <form
      className="stack stack--loose"
      onSubmit={(e) => {
        e.preventDefault();
        void write();
      }}
      noValidate
    >
      <h1>{t('idea.title')}</h1>
      <TextArea
        label={t('script.label')}
        hint={t('script.hint')}
        placeholder={t('script.example')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          saveDraft(e.target.value);
          if (writing.status === 'error') setWriting({ status: 'idle' });
        }}
        maxLength={FREE_TEXT_MAX}
        readOnly={busy}
        rows={12}
        className="script-field"
      />
      {tips.map((tip) => (
        <p key={tip} className="muted">
          {tip}
        </p>
      ))}
      <p className="muted">{t('script.free')}</p>

      <CharacterPhotos names={script.names} photos={photos} onChange={setPhotos} disabled={busy} />

      {writing.status === 'error' && <Alert tone="danger">{writing.message}</Alert>}
      {busy && (
        <div className="thinking" aria-live="polite">
          <Spinner />
          <span>{t('own.thinking')}</span>
        </div>
      )}
      <Button type="submit" loading={busy} fullWidth>
        {busy ? t('own.writing') : t('own.write')}
      </Button>
    </form>
  );
}
