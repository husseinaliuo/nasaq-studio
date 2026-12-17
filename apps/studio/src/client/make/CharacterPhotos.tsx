import { PHOTO_MAX_BYTES, PHOTO_TYPES, type PhotoType, type PhotoView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Alert, Button } from '@nasaq/ui';
import { useEffect, useRef, useState } from 'react';
import { api, projectErrorMessage } from '../session/api';

/** A photo the user gave for one person, by the name written in the scenario. */
export interface NamedPhoto {
  id: string;
  /** The picked file, shown from this browser only. */
  url: string;
  expiresAt: PhotoView['expiresAt'];
}

export type PhotosByName = Record<string, NamedPhoto>;

const isPhotoType = (type: string): type is PhotoType =>
  (PHOTO_TYPES as readonly string[]).includes(type);

/**
 * One row per person in the scenario: add a photo and the video draws that person from it, or
 * leave it and the model designs them from the scenario. Nothing is checked by a model (the
 * owner's decision); the user confirms the rights each time they add one.
 */
export function CharacterPhotos({
  names,
  photos,
  onChange,
  disabled,
}: {
  names: readonly string[];
  photos: PhotosByName;
  onChange: (next: PhotosByName) => void;
  disabled?: boolean;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const forName = useRef<string | null>(null);
  // The previews live as long as the page.
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  function confirmed() {
    forName.current = asking;
    setAsking(null);
    file.current?.click();
  }

  async function picked(chosen: File | undefined) {
    const name = forName.current;
    forName.current = null;
    if (file.current) file.current.value = '';
    if (!chosen || !name) return;
    // Checked here first, so nothing is sent for a file the server would refuse.
    if (!isPhotoType(chosen.type)) return setError(t('photos.errors.PHOTO_TYPE'));
    if (chosen.size > PHOTO_MAX_BYTES) return setError(t('photos.errors.PHOTO_TOO_BIG'));
    setError(null);
    setBusy(name);
    const result = await api.photos.upload(chosen, chosen.type, true);
    setBusy(null);
    if (!result.ok) return setError(projectErrorMessage(result.code));
    const url = URL.createObjectURL(chosen);
    urls.current.push(url);
    const old = photos[name];
    onChange({
      ...photos,
      [name]: { id: result.data.photo.id, url, expiresAt: result.data.photo.expiresAt },
    });
    // The replaced photo is no longer needed: delete it now rather than in 30 days.
    if (old) void api.photos.remove(old.id);
  }

  function remove(name: string) {
    const old = photos[name];
    if (!old) return;
    const next = { ...photos };
    delete next[name];
    onChange(next);
    void api.photos.remove(old.id);
  }

  if (names.length === 0) return null;
  return (
    <section className="stack" aria-labelledby="photos-title">
      <h2 id="photos-title" className="label-heading">
        {t('photos.title')}
      </h2>
      <p className="muted">{t('photos.hint')}</p>
      <input
        ref={file}
        type="file"
        accept={PHOTO_TYPES.join(',')}
        hidden
        onChange={(e) => void picked(e.target.files?.[0])}
      />
      <ul className="photo-rows">
        {names.map((name) => {
          const photo = photos[name];
          return (
            <li key={name} className="photo-row">
              {photo ? (
                <img
                  src={photo.url}
                  alt={t('photos.added', { name })}
                  className="photo-row__thumb"
                />
              ) : (
                <span className="photo-row__thumb photo-row__thumb--empty" aria-hidden="true" />
              )}
              <div className="photo-row__actions">
                <Button
                  variant="secondary"
                  loading={busy === name}
                  disabled={disabled || (busy !== null && busy !== name)}
                  onClick={() => {
                    setError(null);
                    setAsking(name);
                  }}
                >
                  {busy === name
                    ? t('photos.uploading', { name })
                    : photo
                      ? t('photos.change', { name })
                      : t('photos.add', { name })}
                </Button>
                {photo && (
                  <Button
                    variant="ghost"
                    disabled={disabled || busy !== null}
                    onClick={() => remove(name)}
                  >
                    {t('photos.remove', { name })}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {asking && (
        <div className="confirm" role="group" aria-labelledby="rights-title">
          <p id="rights-title" className="confirm__title">
            {t('photos.rightsTitle')}
          </p>
          <p>{t('photos.rightsBody')}</p>
          <div className="row">
            <Button onClick={confirmed}>{t('photos.rightsYes')}</Button>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              {t('photos.rightsNo')}
            </Button>
          </div>
        </div>
      )}
      {Object.keys(photos).some((n) => names.includes(n)) && (
        <p className="muted">{t('photos.cost')}</p>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
    </section>
  );
}
