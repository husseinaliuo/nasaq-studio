import {
  CHARACTER_DESCRIPTION_MAX,
  CHARACTER_NAME_MAX,
  CHARACTER_STYLES,
  cleanCharacterText,
  type CharacterStyle,
  type CharacterView,
  type VoiceId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { VoicePicker } from '@/characters';
import { AppText, Button, Notice, Panel, RadioRow, Screen, TextField } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Loaded =
  | { status: 'loading' }
  | { status: 'ready'; character?: CharacterView }
  | { status: 'error'; message: string };

/** Adds a character (id "new") or changes one: a name, a few words on how they look, a style. */
export default function CharacterScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const router = useRouter();
  const { expire } = useSession();
  const [loaded, setLoaded] = useState<Loaded>(isNew ? { status: 'ready' } : { status: 'loading' });
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [style, setStyle] = useState<CharacterStyle>('realistic');
  const [voiceId, setVoiceId] = useState<VoiceId | undefined>(undefined);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (isNew) return;
    let alive = true;
    void (async () => {
      const r = await api.characters.list();
      if (!alive) return;
      if (!r.ok) {
        if (r.code === 'SIGNED_OUT') await expire();
        else setLoaded({ status: 'error', message: projectErrorMessage(r.code) });
        return;
      }
      const character = r.data.characters.find((c) => c.id === id);
      if (!character) {
        setLoaded({ status: 'error', message: projectErrorMessage('CHARACTER_NOT_FOUND') });
        return;
      }
      setName(character.name);
      setDescription(character.description);
      setStyle(character.style);
      setVoiceId(character.voiceId);
      setLoaded({ status: 'ready', character });
    })();
    return () => {
      alive = false;
    };
  }, [id, isNew, expire]);

  const title = isNew ? t('characters.newTitle') : t('characters.editTitle');
  const back = () => (router.canGoBack() ? router.back() : router.replace('/characters'));

  if (loaded.status !== 'ready') {
    return (
      <Screen>
        <Stack.Screen options={{ title }} />
        {loaded.status === 'loading' ? (
          <ActivityIndicator
            color={colors.inkMuted}
            accessibilityLabel={t('characters.loading')}
            style={styles.spinner}
          />
        ) : (
          <>
            <Notice tone="danger">{loaded.message}</Notice>
            <Button label={t('common.back')} variant="secondary" onPress={back} />
          </>
        )}
      </Screen>
    );
  }

  const cleanName = cleanCharacterText(name);
  const cleanDescription = cleanCharacterText(description);
  const nameError =
    cleanName.length > CHARACTER_NAME_MAX
      ? t('characters.nameTooLong', { max: CHARACTER_NAME_MAX })
      : touched && !cleanName
        ? t('characters.nameEmpty')
        : null;
  const descriptionError =
    cleanDescription.length > CHARACTER_DESCRIPTION_MAX
      ? t('characters.descriptionTooLong', { max: CHARACTER_DESCRIPTION_MAX })
      : touched && !cleanDescription
        ? t('characters.descriptionEmpty')
        : null;

  async function save() {
    setTouched(true);
    setError(null);
    if (!cleanName || !cleanDescription || nameError || descriptionError || saving) return;
    setSaving(true);
    const input = {
      name: cleanName,
      description: cleanDescription,
      style,
      ...(voiceId ? { voiceId } : {}),
    };
    const r = isNew
      ? await api.characters.create(input)
      : await api.characters.update(String(id), input);
    setSaving(false);
    if (r.ok) back();
    else if (r.code === 'SIGNED_OUT') await expire();
    else setError(projectErrorMessage(r.code));
  }

  async function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setError(null);
    const r = await api.characters.remove(String(id));
    setSaving(false);
    if (r.ok) back();
    else if (r.code === 'SIGNED_OUT') await expire();
    else setError(projectErrorMessage(r.code));
  }

  return (
    <Screen
      footer={<Button label={t('characters.save')} busy={saving} onPress={() => void save()} />}
    >
      <Stack.Screen options={{ title }} />
      <TextField
        label={t('characters.nameLabel')}
        hint={t('characters.nameHint')}
        error={nameError}
        value={name}
        onChangeText={setName}
        maxLength={CHARACTER_NAME_MAX + 10}
        editable={!saving}
        returnKeyType="next"
      />
      <TextField
        label={t('characters.descriptionLabel')}
        hint={`${t('characters.descriptionHint')} ${t('idea.counter', {
          count: cleanDescription.length,
          max: CHARACTER_DESCRIPTION_MAX,
        })}`}
        error={descriptionError}
        value={description}
        onChangeText={setDescription}
        maxLength={CHARACTER_DESCRIPTION_MAX + 50}
        editable={!saving}
        multiline
        textAlignVertical="top"
        style={styles.description}
      />
      <AppText variant="label">{t('characters.styleLabel')}</AppText>
      <Panel padded={false}>
        {CHARACTER_STYLES.map((option, i) => (
          <RadioRow
            key={option}
            label={t(`characters.styles.${option}`)}
            selected={option === style}
            divider={i < CHARACTER_STYLES.length - 1}
            onPress={() => setStyle(option)}
          />
        ))}
      </Panel>
      {loaded.character?.hasLook && <AppText variant="small">{t('characters.redrawNote')}</AppText>}
      <VoicePicker value={voiceId} onChange={setVoiceId} disabled={saving} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!isNew && (
        <>
          <Button
            label={confirmDelete ? t('characters.deleteConfirm') : t('characters.delete')}
            variant="danger"
            disabled={saving}
            onPress={() => void remove()}
          />
          <AppText variant="small">{t('characters.deleteHint')}</AppText>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spinner: { paddingVertical: space[6] },
  description: { minHeight: 96 },
});
