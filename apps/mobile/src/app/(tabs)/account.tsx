import type { FailureCode } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { errorMessage, useSession } from '@/session';
import { colors, radius, space } from '@/theme';

type Busy = 'signOut' | 'everywhere' | 'delete' | null;

/** The account: the number signed in, signing out here or everywhere, and deleting the account. */
export default function AccountScreen() {
  const { state, signOut, signOutEverywhere, deleteAccount } = useSession();
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const phone = state.status === 'signedIn' ? state.user.phone : '';

  async function run(
    kind: Exclude<Busy, null>,
    action: () => Promise<{ ok: boolean; code?: FailureCode }>,
  ) {
    setBusy(kind);
    setError(null);
    const r = await action();
    // On success the session ends and the navigator opens the sign-in screen by itself.
    if (!r.ok && r.code) {
      setBusy(null);
      setError(errorMessage(r.code));
    }
  }

  function confirmEverywhere() {
    Alert.alert(t('auth.signOutEverywhereTitle'), t('auth.signOutEverywhereBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('auth.signOutEverywhere'),
        onPress: () => void run('everywhere', signOutEverywhere),
      },
    ]);
  }

  function confirmDelete() {
    Alert.alert(t('auth.deleteTitle'), t('auth.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('auth.deleteAction'),
        style: 'destructive',
        onPress: () => void run('delete', deleteAccount),
      },
    ]);
  }

  return (
    <Screen edges={[]}>
      <Panel>
        <View style={styles.phone}>
          <AppText variant="label">{t('account.phoneLabel')}</AppText>
          <AppText variant="heading">{t('account.phoneValue', { phone })}</AppText>
        </View>
      </Panel>

      {error && <Notice tone="danger">{error}</Notice>}

      <View style={styles.section}>
        <AppText variant="label" accessibilityRole="header">
          {t('account.privacyTitle')}
        </AppText>
        <Panel padded={false}>
          <Link href="/consent" asChild>
            <LinkRow icon="privacy-tip" label={t('account.aiConsent')} />
          </Link>
        </Panel>
      </View>

      <View style={styles.section}>
        <AppText variant="label" accessibilityRole="header">
          {t('account.helpTitle')}
        </AppText>
        <Panel padded={false}>
          <Link href="/help" asChild>
            <LinkRow icon="help-outline" label={t('account.help')} />
          </Link>
        </Panel>
      </View>

      <View style={styles.section}>
        <AppText variant="label" accessibilityRole="header">
          {t('account.sessionsTitle')}
        </AppText>
        <Button
          label={t('auth.signOut')}
          variant="secondary"
          busy={busy === 'signOut'}
          disabled={busy !== null}
          onPress={() => void run('signOut', async () => (await signOut(), { ok: true }))}
        />
        <Button
          label={t('auth.signOutEverywhere')}
          variant="secondary"
          busy={busy === 'everywhere'}
          disabled={busy !== null}
          onPress={confirmEverywhere}
        />
      </View>

      <View style={[styles.section, styles.danger]}>
        <AppText variant="label" tone="danger" accessibilityRole="header">
          {t('account.dangerTitle')}
        </AppText>
        <AppText variant="small">{t('account.dangerBody')}</AppText>
        <Button
          label={t('auth.deleteAccount')}
          variant="danger"
          busy={busy === 'delete'}
          disabled={busy !== null}
          onPress={confirmDelete}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  phone: { gap: space[1] },
  section: { gap: space[3] },
  danger: {
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: space[4],
  },
});
