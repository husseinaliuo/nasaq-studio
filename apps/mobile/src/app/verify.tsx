import { CODE_LENGTH } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import * as Haptics from 'expo-haptics';
import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import { AppText, Button, CodeInput, Notice, Screen } from '@/components';
import { errorMessage, RESEND_AFTER, useSession } from '@/session';
import { space } from '@/theme';

/** Step 2 of signing in: the 6-digit code. It goes in by itself once the sixth digit is typed. */
export default function VerifyScreen() {
  const {
    phone = '',
    shown = '',
    agreed = '',
  } = useLocalSearchParams<{ phone: string; shown: string; agreed: string }>();
  const { verifyCode, requestCode } = useSession();
  const input = useRef<TextInputInstance>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [wait, setWait] = useState(RESEND_AFTER);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  async function submit(value = code) {
    if (busy || value.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const r = await verifyCode(phone, value, agreed === '1');
    if (r.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      // The signed-in screens open by themselves: the navigator's guard moves on.
      return;
    }
    setBusy(false);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(errorMessage(r.code));
    setCode('');
    input.current?.focus();
  }

  async function resend() {
    if (resending || wait > 0) return;
    setResending(true);
    setError(null);
    setNotice(null);
    const r = await requestCode(phone);
    setResending(false);
    if (!r.ok) return setError(errorMessage(r.code));
    setCode('');
    setWait(RESEND_AFTER);
    setNotice(t('auth.resent'));
    input.current?.focus();
  }

  // Opened without a number (an old link, a restored app): start from the number.
  if (!phone) return <Redirect href="/sign-in" />;

  return (
    <Screen>
      <Stack.Screen options={{ title: t('auth.codeTitle') }} />
      <AppText variant="muted">{t('auth.codeSent', { phone: shown || phone })}</AppText>

      <CodeInput
        ref={input}
        label={t('auth.codeFieldLabel')}
        value={code}
        onChange={(next) => {
          setCode(next);
          if (error) setError(null);
        }}
        onComplete={(full) => void submit(full)}
        invalid={!!error}
        editable={!busy}
      />

      {error && <Notice tone="danger">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      <Button
        label={t('auth.signIn')}
        busy={busy}
        disabled={code.length !== CODE_LENGTH}
        onPress={() => void submit()}
      />

      <View style={styles.more}>
        {wait > 0 ? (
          <AppText variant="small" accessibilityLiveRegion="none">
            {t('auth.resendIn', { seconds: wait })}
          </AppText>
        ) : (
          <Button
            label={t('auth.resend')}
            variant="secondary"
            busy={resending}
            onPress={() => void resend()}
          />
        )}
        <Button label={t('auth.changePhone')} variant="quiet" onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  more: { gap: space[3] },
});
