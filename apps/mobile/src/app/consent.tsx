import { AI_CONSENT_VERSION } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Panel, Screen } from '@/components';
import { api, errorMessage, useSession } from '@/session';
import { colors, space } from '@/theme';

type Load = { status: 'loading' } | { status: 'ready'; granted: boolean } | { status: 'error' };

/**
 * What goes to the AI providers, and to whom (plan section 10, Apple rule 5.1.2(i)). Asked
 * before the first idea is sent; from the account screen it also takes the consent back.
 */
export default function ConsentScreen() {
  const router = useRouter();
  const { expire } = useSession();
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    void (async () => {
      const r = await api.consents.get();
      if (!live) return;
      if (r.ok) setLoad({ status: 'ready', granted: r.data.aiProcessing.granted });
      else if (r.code === 'SIGNED_OUT') await expire();
      else setLoad({ status: 'error' });
    })();
    return () => {
      live = false;
    };
  }, [attempt, expire]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  async function change(agree: boolean) {
    setBusy(true);
    setError(null);
    const r = agree
      ? await api.consents.agreeToAi(AI_CONSENT_VERSION)
      : await api.consents.withdrawAi();
    setBusy(false);
    if (r.ok) {
      setLoad({ status: 'ready', granted: r.data.aiProcessing.granted });
      if (agree) back();
    } else if (r.code === 'SIGNED_OUT') {
      await expire();
    } else {
      setError(errorMessage(r.code));
    }
  }

  const granted = load.status === 'ready' && load.granted;
  const footer =
    load.status !== 'ready' ? undefined : granted ? (
      <Button
        label={t('consent.withdraw')}
        variant="secondary"
        busy={busy}
        onPress={() => void change(false)}
      />
    ) : (
      <View style={styles.actions}>
        <Button label={t('consent.agree')} busy={busy} onPress={() => void change(true)} />
        <Button label={t('consent.notNow')} variant="quiet" disabled={busy} onPress={back} />
      </View>
    );

  return (
    <Screen footer={footer}>
      <Stack.Screen options={{ title: t('consent.title') }} />
      <AppText variant="title" accessibilityRole="header">
        {t('consent.heading')}
      </AppText>
      <AppText>{t('consent.intro')}</AppText>
      <Panel>
        <View style={styles.list}>
          {(['what', 'who', 'why', 'kept'] as const).map((part) => (
            <View key={part} style={styles.item}>
              <AppText variant="label">{t(`consent.${part}.title`)}</AppText>
              <AppText variant="small">{t(`consent.${part}.body`)}</AppText>
            </View>
          ))}
        </View>
      </Panel>
      <AppText variant="small" tone="muted">
        {t('consent.later')}
      </AppText>
      {load.status === 'loading' && (
        <ActivityIndicator color={colors.inkMuted} accessibilityLabel={t('consent.loading')} />
      )}
      {load.status === 'error' && (
        <>
          <Notice tone="danger">{errorMessage('network')}</Notice>
          <Button
            label={t('consent.retry')}
            variant="secondary"
            onPress={() => {
              setLoad({ status: 'loading' });
              setAttempt((a) => a + 1);
            }}
          />
        </>
      )}
      {granted && <Notice tone="success">{t('consent.granted')}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: space[2] },
  list: { gap: space[4] },
  item: { gap: space[1] },
});
