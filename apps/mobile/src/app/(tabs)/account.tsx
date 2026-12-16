import type { FailureCode } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Link, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { AppText, Button, LinkRow, Notice, Panel, Screen } from '@/components';
import { enablePush } from '@/push';
import { errorMessage, useSession } from '@/session';
import { api } from '@/session/api';
import { colors, radius, space } from '@/theme';

type Busy = 'signOut' | 'everywhere' | 'delete' | null;

/**
 * The account: the number signed in, whether offers may come by notification, signing out here
 * or everywhere, and deleting the account.
 */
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

      <Offers />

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

/**
 * Offers come only to those who turn them on here (Apple's rule 4.5.4): off until then, and
 * turning them on first asks the phone to allow notifications. Read again each time the screen
 * opens, so a choice made on another phone shows.
 */
function Offers() {
  const [on, setOn] = useState<boolean | null>(null);
  // What the switch shows while the phone and the server answer.
  const [pending, setPending] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      void api.push.preferences().then((r) => {
        if (!live) return;
        if (!r.ok) return setNote(errorMessage(r.code));
        setOn(r.data.preferences.offers);
        setNote(null);
      });
      return () => {
        live = false;
      };
    }, []),
  );

  async function choose(next: boolean) {
    setPending(next);
    setNote(null);
    const phone = next ? await enablePush(true) : 'on';
    if (phone === 'on') {
      const r = await api.push.setPreferences({ offers: next });
      if (r.ok) setOn(r.data.preferences.offers);
      else setNote(t('account.offersFailed'));
    } else {
      setNote(t(phone === 'blocked' ? 'account.offersBlocked' : 'account.offersFailed'));
    }
    setPending(null);
  }

  return (
    <View style={styles.section}>
      <AppText variant="label" accessibilityRole="header">
        {t('account.notificationsTitle')}
      </AppText>
      <Panel>
        <View style={styles.switchRow}>
          <View style={styles.flex}>
            <AppText>{t('account.offers')}</AppText>
            <AppText variant="meta">{t('account.offersHint')}</AppText>
          </View>
          <Switch
            accessibilityLabel={t('account.offers')}
            accessibilityHint={t('account.offersHint')}
            value={pending ?? on === true}
            disabled={on === null || pending !== null}
            onValueChange={(next) => void choose(next)}
            trackColor={{ false: colors.borderStrong, true: colors.accent }}
            thumbColor={colors.surfaceRaised}
            ios_backgroundColor={colors.borderStrong}
          />
        </View>
      </Panel>
      {note && <Notice tone="warning">{note}</Notice>}
    </View>
  );
}

const styles = StyleSheet.create({
  phone: { gap: space[1] },
  section: { gap: space[3] },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  flex: { flex: 1, gap: space[1] },
  danger: {
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: space[4],
  },
});
