import type { PhotoView } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { useState } from 'react';
import { Alert, Image, StyleSheet, View } from 'react-native';
import { AppText, Button } from '@/components';
import { api, projectErrorMessage } from '@/session';
import { colors, radius, space } from '@/theme';
import { photoBody, pickPhoto } from './picker';

/** A photo the user gave for one person, by the name written in the scenario. */
export interface NamedPhoto {
  id: string;
  uri: string;
  expiresAt: PhotoView['expiresAt'];
}

export type PhotosByName = Record<string, NamedPhoto>;

/** Asks the user to confirm they may use the photo, and its people agreed. */
const confirmRights = () =>
  new Promise<boolean>((resolve) => {
    Alert.alert(t('photos.rightsTitle'), t('photos.rightsBody'), [
      { text: t('photos.rightsNo'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('photos.rightsYes'), onPress: () => resolve(true) },
    ]);
  });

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
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function add(name: string) {
    setError(null);
    if (!(await confirmRights())) return;
    const picked = await pickPhoto();
    if (picked === 'denied') {
      setError(t('photos.permission'));
      return;
    }
    if (!picked) return;
    setBusy(name);
    try {
      const result = await api.photos.upload(await photoBody(picked.uri), picked.type, true);
      if (!result.ok) {
        setError(projectErrorMessage(result.code));
        return;
      }
      const old = photos[name];
      onChange({
        ...photos,
        [name]: {
          id: result.data.photo.id,
          uri: picked.uri,
          expiresAt: result.data.photo.expiresAt,
        },
      });
      // The replaced photo is no longer needed: delete it now rather than in 30 days.
      if (old) void api.photos.remove(old.id);
    } catch {
      setError(projectErrorMessage('network'));
    } finally {
      setBusy(null);
    }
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
    <View style={styles.box}>
      <AppText variant="label">{t('photos.title')}</AppText>
      <AppText variant="small" tone="muted">
        {t('photos.hint')}
      </AppText>
      {names.map((name) => {
        const photo = photos[name];
        return (
          <View key={name} style={styles.row}>
            {photo ? (
              <Image
                source={{ uri: photo.uri }}
                style={styles.thumb}
                accessibilityLabel={t('photos.added', { name })}
              />
            ) : (
              <View style={[styles.thumb, styles.empty]} />
            )}
            <View style={styles.actions}>
              <Button
                variant="secondary"
                label={
                  busy === name
                    ? t('photos.uploading', { name })
                    : photo
                      ? t('photos.change', { name })
                      : t('photos.add', { name })
                }
                busy={busy === name}
                disabled={disabled || (busy !== null && busy !== name)}
                onPress={() => void add(name)}
              />
              {photo && (
                <Button
                  variant="quiet"
                  label={t('photos.remove', { name })}
                  disabled={disabled || busy !== null}
                  onPress={() => remove(name)}
                />
              )}
            </View>
          </View>
        );
      })}
      {Object.keys(photos).some((n) => names.includes(n)) && (
        <AppText variant="small" tone="muted">
          {t('photos.cost')}
        </AppText>
      )}
      {error && (
        <AppText variant="small" tone="danger">
          {error}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  thumb: { width: 64, height: 85, borderRadius: radius.control },
  empty: { borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  actions: { flex: 1, gap: space[2] },
});
