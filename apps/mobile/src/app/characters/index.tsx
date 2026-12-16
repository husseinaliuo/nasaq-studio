import { CHARACTERS_MAX } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { useCharacters } from '@/characters';
import { colors, space } from '@/theme';

/** The characters the user saved: each row opens it to change or delete. */
export default function CharactersScreen() {
  const router = useRouter();
  const list = useCharacters();
  const characters = list.status === 'loading' ? undefined : list.characters;
  const full = (characters?.length ?? 0) >= CHARACTERS_MAX;

  return (
    <Screen
      footer={
        characters && !full ? (
          <Button
            label={t('characters.add')}
            onPress={() => router.push({ pathname: '/characters/[id]', params: { id: 'new' } })}
          />
        ) : undefined
      }
    >
      <Stack.Screen options={{ title: t('characters.title') }} />
      <AppText tone="muted">{t('characters.intro')}</AppText>

      {list.status === 'loading' && (
        <ActivityIndicator
          color={colors.inkMuted}
          accessibilityLabel={t('characters.loading')}
          style={styles.spinner}
        />
      )}

      {list.status === 'error' && (
        <>
          <Notice tone="danger">{list.message}</Notice>
          <Button label={t('characters.retry')} variant="secondary" onPress={list.reload} />
        </>
      )}

      {characters && characters.length > 0 && (
        <>
          <Panel padded={false}>
            {characters.map((c) => (
              <LinkRow
                key={c.id}
                icon={c.hasLook ? 'face' : 'person-outline'}
                label={c.name}
                meta={t(c.hasLook ? 'characters.rowDrawn' : 'characters.row', {
                  style: t(`characters.styles.${c.style}`),
                })}
                onPress={() => router.push({ pathname: '/characters/[id]', params: { id: c.id } })}
              />
            ))}
          </Panel>
          <AppText variant="meta">
            {t('characters.count', { count: characters.length, max: CHARACTERS_MAX })}
          </AppText>
          {full && <Notice tone="warning">{t('characters.full', { max: CHARACTERS_MAX })}</Notice>}
        </>
      )}

      {list.status === 'ready' && characters?.length === 0 && (
        <View style={styles.empty}>
          <AppText variant="heading" accessibilityRole="header">
            {t('characters.emptyTitle')}
          </AppText>
          <AppText variant="muted">{t('characters.emptyBody')}</AppText>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spinner: { paddingVertical: space[6] },
  empty: { gap: space[3], paddingTop: space[2] },
});
