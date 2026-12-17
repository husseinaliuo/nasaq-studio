import type { ProjectSummary } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Link, useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, FilterTabs, Icon, Notice, PageTitle } from '@/components';
import { ProjectPoster, useProjects } from '@/projects';
import { refreshPreviews } from '@/projects/previewBudget';
import { colors, fonts, gradients, radius, space } from '@/theme';

type Filter = 'all' | 'draft' | 'writing' | 'failed';

const matches = (p: ProjectSummary, f: Filter) =>
  f === 'all' || p.status === f || (f === 'failed' && p.status === 'refused');

/**
 * Every scenario the user wrote, newest first, as a grid of posters. Above them, the saved
 * characters in a violet strip, and words that filter the grid by state. Each poster opens its
 * scenario to read or edit.
 */
export default function LibraryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const list = useProjects();
  const projects = list.status === 'loading' ? undefined : list.projects;
  const [filter, setFilter] = useState<Filter>('all');
  const shown = projects?.filter((p) => matches(p, filter));
  // Two posters to a row, the page margin on each side and a gap between.
  const cell = (Math.min(useWindowDimensions().width, 608) - space[4] * 2 - space[3]) / 2;

  return (
    <ScrollView
      onScroll={refreshPreviews}
      scrollEventThrottle={100}
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space[3] }]}
    >
      <View style={styles.pad}>
        <PageTitle title={t('library.title')} />
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={t('common.pair', {
            first: t('library.characters'),
            second: t('library.charactersMeta'),
          })}
          onPress={() => router.push('/characters')}
          style={({ pressed }) => [styles.chars, pressed && styles.pressed]}
        >
          <View style={styles.charsMark}>
            <Icon name="groups" size={24} color={colors.ink} />
          </View>
          <View style={styles.charsText}>
            <AppText style={styles.charsTitle}>{t('library.characters')}</AppText>
            <AppText variant="meta" style={styles.charsMeta}>
              {t('library.charactersMeta')}
            </AppText>
          </View>
          <Icon name="chevron-left" size={22} color={colors.ink} />
        </Pressable>
      </View>

      {projects && projects.length > 0 && (
        <FilterTabs
          accessibilityLabel={t('library.title')}
          value={filter}
          onChange={setFilter}
          options={[
            { key: 'all', label: t('homeTemplates.categories.all') },
            { key: 'draft', label: t('library.status.draft') },
            { key: 'writing', label: t('library.status.writing') },
            { key: 'failed', label: t('library.status.failed') },
          ]}
        />
      )}

      <View style={styles.pad}>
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

        {shown && shown.length > 0 && (
          <View style={styles.grid}>
            {shown.map((p) => (
              <ProjectPoster key={p.id} project={p} style={{ width: cell }} />
            ))}
          </View>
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
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surface },
  content: { paddingBottom: space[7], gap: space[4] },
  pad: { paddingHorizontal: space[4], gap: space[4] },
  chars: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[3],
    borderRadius: radius.poster,
    borderWidth: 1,
    borderColor: 'rgba(139,123,255,0.35)',
    backgroundColor: colors.surfaceRaised,
    backgroundImage: gradients.violet,
  },
  pressed: { opacity: 0.85 },
  charsMark: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(139,123,255,0.35)',
  },
  charsText: { flex: 1 },
  charsTitle: { fontFamily: fonts.displayBold, fontSize: 16, lineHeight: 24 },
  charsMeta: { color: '#d4cff7' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
  spinner: { paddingVertical: space[6] },
  empty: { gap: space[3], paddingTop: space[4] },
});
