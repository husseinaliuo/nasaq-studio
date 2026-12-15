import { t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, Button, Screen } from '@/components';
import { useSession } from '@/session';
import { colors, radius, space } from '@/theme';

/** The first screen after signing in. The studio itself comes in the next steps of phase 1. */
export default function StartScreen() {
  const { state } = useSession();
  const phone = state.status === 'signedIn' ? state.user.phone : '';
  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.head}>
        <AppText variant="title" accessibilityRole="header">
          {t('start.title')}
        </AppText>
        <AppText variant="muted">{t('start.signedInAs', { phone })}</AppText>
      </View>
      <View style={styles.card}>
        <AppText>{t('start.body')}</AppText>
      </View>
      <Link href="/account" asChild>
        <Button label={t('start.accountLink')} variant="secondary" />
      </Link>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { gap: space[1], paddingTop: space[6] },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space[5],
  },
});
