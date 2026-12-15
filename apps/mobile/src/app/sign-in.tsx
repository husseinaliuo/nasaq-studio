import { normalizeIraqiMobile, phoneInputValue } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen, TextField } from '@/components';
import { errorMessage, useSession, type ExitReason } from '@/session';
import { space } from '@/theme';

const exitNotice: Record<ExitReason, string> = {
  deleted: t('auth.deleted'),
  signedOutEverywhere: t('auth.signedOutEverywhere'),
  expired: t('auth.sessionExpired'),
};

/** Step 1 of signing in: the mobile number. The code goes out on WhatsApp or by SMS. */
export default function SignInScreen() {
  const { requestCode, exitReason } = useSession();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send() {
    if (busy) return;
    // Check the number here first: no round trip, and no SMS credit spent on a typo.
    if (!normalizeIraqiMobile(phone)) return setError(t('auth.errors.INVALID_PHONE'));
    setBusy(true);
    setError(null);
    const r = await requestCode(phone);
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.code));
    router.push({ pathname: '/verify', params: { phone, shown: r.data.phone } });
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.brand}>
        <AppText variant="title" accessibilityRole="header">
          {t('app.name')}
        </AppText>
        <AppText variant="muted">{t('app.tagline')}</AppText>
      </View>

      {exitReason && <Notice tone="success">{exitNotice[exitReason]}</Notice>}

      <View style={styles.form}>
        <AppText variant="heading" accessibilityRole="header">
          {t('auth.title')}
        </AppText>
        <AppText variant="muted">{t('auth.intro')}</AppText>
        <TextField
          label={t('auth.phoneLabel')}
          hint={t('auth.phoneHint')}
          error={error}
          value={phone}
          onChangeText={(text) => {
            setPhone(phoneInputValue(text));
            if (error) setError(null);
          }}
          ltr
          keyboardType="phone-pad"
          inputMode="tel"
          textContentType="telephoneNumber"
          autoComplete="tel"
          returnKeyType="send"
          onSubmitEditing={() => void send()}
          maxLength={16}
          autoFocus
          testID="phone-input"
        />
        <Button label={t('auth.sendCode')} busy={busy} onPress={() => void send()} />
        <Button
          label={t('auth.needHelp')}
          variant="quiet"
          disabled={busy}
          onPress={() => router.push('/help')}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { gap: space[1], paddingTop: space[6], paddingBottom: space[2] },
  form: { gap: space[4] },
});
