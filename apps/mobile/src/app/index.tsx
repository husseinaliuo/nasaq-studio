import { t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen } from '@/components';
import { useCredits } from '@/credits';
import { useSession } from '@/session';
import { colors, radius, space } from '@/theme';

/** The first screen after signing in. The studio itself comes in the next steps of phase 1. */
export default function StartScreen() {
  const { state } = useSession();
  const phone = state.status === 'signedIn' ? state.user.phone : '';
  const credits = useCredits();
  const balance = credits.status === 'loading' ? undefined : credits.data?.balance;
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.head}>
        <AppText variant="title" accessibilityRole="header">
          {t('start.title')}
        </AppText>
        <AppText variant="muted">{t('start.signedInAs', { phone })}</AppText>
      </View>
      <View style={styles.card}>
        <AppText variant="label">{t('start.balanceLabel')}</AppText>
        {balance === undefined ? (
          credits.status === 'loading' && (
            <ActivityIndicator
              color={colors.lapis}
              accessibilityLabel={t('credits.loading')}
              style={styles.spinner}
            />
          )
        ) : (
          <AppText variant="title" tone="lapis">
            {t('credits.balanceValue', { count: balance })}
          </AppText>
        )}
      </View>
      {credits.status === 'error' && <Notice tone="danger">{credits.message}</Notice>}
      <View style={styles.card}>
        <AppText>{t('start.body')}</AppText>
      </View>
      <Link href="/new" asChild>
        <Button label={t('start.newProject')} />
      </Link>
      <Link href="/credits" asChild>
        <Button label={t('start.creditsLink')} variant="secondary" />
      </Link>
      <Link href="/account" asChild>
        <Button label={t('start.accountLink')} variant="secondary" />
      </Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space[1], paddingTop: space[6] },
  spinner: { alignSelf: 'flex-start', paddingVertical: space[2] },
  card: {
    gap: space[1],
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space[5],
  },
});
