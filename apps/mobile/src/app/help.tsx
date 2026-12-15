import { HELP_QUESTIONS, SUPPORT_EMAIL, supportMailto } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Panel, Screen } from '@/components';
import { space } from '@/theme';

/** Common questions and a way to write to the team. Open signed in or out, since a missing code is a reason to ask. */
export default function HelpScreen() {
  const [mailFailed, setMailFailed] = useState(false);

  async function writeToUs() {
    setMailFailed(false);
    try {
      await Linking.openURL(supportMailto(t('help.mailSubject')));
    } catch {
      setMailFailed(true);
    }
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: t('help.title') }} />
      <AppText variant="title" accessibilityRole="header">
        {t('help.heading')}
      </AppText>
      <Panel>
        <View style={styles.list}>
          {HELP_QUESTIONS.map((q) => (
            <View key={q} style={styles.item}>
              <AppText variant="label" accessibilityRole="header">
                {t(`help.questions.${q}.q`)}
              </AppText>
              <AppText variant="small">{t(`help.questions.${q}.a`)}</AppText>
            </View>
          ))}
        </View>
      </Panel>

      <View style={styles.contact}>
        <AppText variant="heading" accessibilityRole="header">
          {t('help.contactTitle')}
        </AppText>
        <AppText variant="muted">{t('help.contactBody')}</AppText>
        <AppText selectable>{t('help.email', { email: SUPPORT_EMAIL })}</AppText>
        <Button label={t('help.contactAction')} onPress={() => void writeToUs()} />
        {mailFailed && (
          <Notice tone="danger">{t('help.mailFailed', { email: SUPPORT_EMAIL })}</Notice>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[4] },
  item: { gap: space[1] },
  contact: { gap: space[3] },
});
