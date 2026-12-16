import { t } from '@nasaq/i18n';
import { Link, useRouter } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { ProjectRow, useProjects } from '@/projects';
import { colors, space } from '@/theme';

/** Every scenario the user wrote, newest first. Each row opens it to read or edit. */
export default function LibraryScreen() {
  const router = useRouter();
  const list = useProjects();
  const projects = list.status === 'loading' ? undefined : list.projects;

  return (
    <Screen edges={[]}>
      <Panel padded={false}>
        <LinkRow
          icon="groups"
          label={t('library.characters')}
          meta={t('library.charactersMeta')}
          onPress={() => router.push('/characters')}
        />
      </Panel>
      {list.status === 'loading' && (
        <ActivityIndicator
          color={colors.inkMuted}
          accessibilityLabel={t('library.loading')}
          style={styles.spinner}
        />
      )}

      {list.status === 'error' && (
        <>
          <Notice tone="danger">{list.message}</Notice>
          <Button label={t('library.retry')} variant="secondary" onPress={list.reload} />
        </>
      )}

      {projects && projects.length > 0 && (
        <Panel padded={false}>
          {projects.map((p) => (
            <ProjectRow key={p.id} project={p} />
          ))}
        </Panel>
      )}

      {list.status === 'ready' && projects?.length === 0 && (
        <View style={styles.empty}>
          <AppText variant="heading" accessibilityRole="header">
            {t('library.emptyTitle')}
          </AppText>
          <AppText variant="muted">{t('library.emptyBody')}</AppText>
          <Link href="/new" asChild>
            <Button icon="add-circle" label={t('start.newProject')} />
          </Link>
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  spinner: { paddingVertical: space[6] },
  empty: { gap: space[3], paddingTop: space[4] },
});
