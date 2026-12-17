import { normalizeIraqiMobile, phoneInputValue } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Panel, RadioRow, Screen, TextField } from '@/components';
import { errorMessage, useSession, type ExitReason } from '@/session';
import { colors, fonts, gradients, radius, space } from '@/theme';
import greetingPicture from '../../assets/templates/greeting.jpg';
import sunMark from '../../assets/images/header-mark.png';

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
  // The AI consent (Apple rule 5.1.2(i)), asked here once instead of on a screen of its own.
  const [agreed, setAgreed] = useState(false);
  const [agreeError, setAgreeError] = useState(false);
  const [details, setDetails] = useState(false);

  async function send() {
    if (busy) return;
    // Check the number here first: no round trip, and no SMS credit spent on a typo.
    if (!normalizeIraqiMobile(phone)) return setError(t('auth.errors.INVALID_PHONE'));
    if (!agreed) return setAgreeError(true);
    setBusy(true);
    setError(null);
    const r = await requestCode(phone);
    setBusy(false);
    if (!r.ok) return setError(errorMessage(r.code));
    router.push({ pathname: '/verify', params: { phone, shown: r.data.phone, agreed: '1' } });
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={styles.brand}>
        <Image
          source={greetingPicture}
          resizeMode="cover"
          style={styles.poster}
          accessibilityIgnoresInvertColors
        />
        <View style={styles.shade} pointerEvents="none" />
        <View style={styles.brandWords}>
          <Image source={sunMark} style={styles.mark} accessibilityIgnoresInvertColors />
          <AppText accessibilityRole="header" style={styles.name}>
            {t('app.name')}
          </AppText>
          <AppText variant="small" style={styles.tagline}>
            {t('app.tagline')}
          </AppText>
        </View>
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
        <Panel padded={false}>
          <RadioRow
            multiple
            divider={false}
            label={t('auth.agreeLabel')}
            selected={agreed}
            onPress={() => {
              setAgreed((a) => !a);
              setAgreeError(false);
            }}
          />
        </Panel>
        <Button
          label={details ? t('auth.agreeDetailsHide') : t('auth.agreeDetails')}
          variant="quiet"
          onPress={() => setDetails((d) => !d)}
        />
        {details && (
          <View style={styles.details}>
            {(['what', 'who', 'why', 'kept'] as const).map((part) => (
              <View key={part} style={styles.item}>
                <AppText variant="label">{t(`consent.${part}.title`)}</AppText>
                <AppText variant="small">{t(`consent.${part}.body`)}</AppText>
              </View>
            ))}
            <AppText variant="small" tone="muted">
              {t('consent.later')}
            </AppText>
          </View>
        )}
        {agreeError && <Notice tone="danger">{t('auth.agreeFirst')}</Notice>}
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
  brand: {
    minHeight: 260,
    justifyContent: 'flex-end',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.surfaceRaised,
  },
  poster: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  shade: { ...StyleSheet.absoluteFill, backgroundImage: gradients.poster },
  brandWords: { padding: space[5], gap: 2 },
  mark: { width: 44, height: 44, marginBottom: space[2] },
  name: { fontFamily: fonts.displayHeavy, fontSize: 34, lineHeight: 46, color: colors.ink },
  tagline: { color: '#ddd8cd' },
  form: { gap: space[4] },
  details: { gap: space[3] },
  item: { gap: space[1] },
});
