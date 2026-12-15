import { VOICE_IDS, type VoiceId } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { StyleSheet, View } from 'react-native';
import { AppText, Choices } from '@/components';
import { space } from '@/theme';

/** Picks a voice from the library, or leaves it to the writer (the first option). */
export function VoicePicker({
  value,
  onChange,
  disabled = false,
}: {
  value: VoiceId | undefined;
  onChange: (voice: VoiceId | undefined) => void;
  disabled?: boolean;
}) {
  const options = [t('voices.auto'), ...VOICE_IDS.map((id) => t(`voices.items.${id}`))];
  const selected = value ? VOICE_IDS.indexOf(value) + 1 : 0;
  return (
    <View style={styles.group}>
      <AppText variant="label">{t('voices.label')}</AppText>
      <AppText variant="small" tone="muted">
        {t('voices.hint')}
      </AppText>
      <Choices
        label={t('voices.label')}
        options={options}
        selected={selected}
        onSelect={(i) => onChange(i === 0 ? undefined : VOICE_IDS[i - 1])}
        disabled={disabled}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
});
