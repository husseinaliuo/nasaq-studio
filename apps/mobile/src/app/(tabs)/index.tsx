import { t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { useCredits } from '@/credits';
import { ProjectRow, useProjects } from '@/projects';
import { useSession } from '@/session';
import { colors, space } from '@/theme';

/** The first screen after signing in: one clear way to start, and the balance in plain sight. */
export default function StartScreen() {
  const { state } = useSession();
  const phone = state.status === 'signedIn' ? state.user.phone : '';
  const credits = useCredits();
  const balance = credits.status === 'loading' ? undefined : credits.data?.balance;
  const list = useProjects();
  const recent = list.status === 'loading' ? [] : (list.projects ?? []).slice(0, RECENT);
  return (
    <Screen
      edges={['top']}
      footer={
        <Link href="/new" asChild>
          <Button label={t('start.newProject')} />
        </Link>
      }
    >
      <View style={styles.top}>
        <AppText variant="title" accessibilityRole="header">
          {t('start.wordmark')}
        </AppText>
        {balance === undefined ? (
          credits.status === 'loading' && (
            <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('credits.loading')} />
          )
        ) : (
          <AppText variant="label">{t('credits.balanceValue', { count: balance })}</AppText>
        )}
      </View>

      <View style={styles.hero}>
        <AppText variant="title" style={styles.heroLine}>
          {t('start.hero')}
        </AppText>
        <AppText variant="muted">{t('start.body')}</AppText>
      </View>

      {credits.status === 'error' && <Notice tone="danger">{credits.message}</Notice>}

      {recent.length > 0 && (
        <View style={styles.section}>
          <AppText variant="label" accessibilityRole="header">
            {t('start.recentTitle')}
          </AppText>
          <Panel padded={false}>
            {recent.map((p) => (
              <ProjectRow key={p.id} project={p} />
            ))}
            {list.status !== 'loading' && (list.projects?.length ?? 0) > RECENT && (
              <Link href="/library" asChild>
                <LinkRow label={t('start.allLink')} />
              </Link>
            )}
          </Panel>
        </View>
      )}

      <AppText variant="meta">{t('start.signedInAs', { phone })}</AppText>
    </Screen>
  );
}

/** How many of the newest scenarios the start screen shows; the rest are in the library. */
const RECENT = 3;

const styles = StyleSheet.create({
  section: { gap: space[3] },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space[2],
  },
  hero: { gap: space[3], paddingTop: space[6], paddingBottom: space[2] },
  heroLine: { fontSize: 36, lineHeight: 42 },
});
