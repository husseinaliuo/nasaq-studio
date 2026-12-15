import { t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { useCredits } from '@/credits';
import { useSession } from '@/session';
import { colors, space } from '@/theme';

/** The first screen after signing in: one clear way to start, and the balance in plain sight. */
export default function StartScreen() {
  const { state } = useSession();
  const phone = state.status === 'signedIn' ? state.user.phone : '';
  const credits = useCredits();
  const balance = credits.status === 'loading' ? undefined : credits.data?.balance;
  return (
    <Screen
      edges={['top', 'bottom']}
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

      <Panel padded={false}>
        <Link href="/credits" asChild>
          <LinkRow label={t('start.creditsLink')} />
        </Link>
        <Link href="/account" asChild>
          <LinkRow label={t('start.accountLink')} />
        </Link>
      </Panel>

      <AppText variant="meta">{t('start.signedInAs', { phone })}</AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: space[2],
  },
  hero: { gap: space[3], paddingTop: space[6], paddingBottom: space[2] },
  heroLine: { fontSize: 36, lineHeight: 42 },
});
