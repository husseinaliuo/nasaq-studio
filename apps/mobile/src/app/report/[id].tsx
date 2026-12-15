import { REPORT_NOTE_MAX, REPORT_REASONS, type ReportReason } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { AppText, Button, Notice, Panel, RadioRow, Screen, TextField } from '@/components';
import { api, projectErrorMessage, useSession } from '@/session';

/** Reports one video (plan section 10): pick why, add a note if they like, and send. */
export default function ReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { expire } = useSession();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const back = () => (router.canGoBack() ? router.back() : router.replace(`/generation/${id}`));

  if (sent) {
    return (
      <Screen footer={<Button label={t('report.back')} variant="secondary" onPress={back} />}>
        <Stack.Screen options={{ title: t('report.title') }} />
        <Notice tone="success">{t('report.sent')}</Notice>
      </Screen>
    );
  }

  const send = async () => {
    if (!reason) return;
    setSending(true);
    setError(null);
    const r = await api.generations.report(String(id), reason, note.trim() || undefined);
    setSending(false);
    if (r.ok) setSent(true);
    else if (r.code === 'SIGNED_OUT') await expire();
    else setError(projectErrorMessage(r.code));
  };

  return (
    <Screen
      footer={
        <Button
          label={t('report.send')}
          variant="danger"
          busy={sending}
          disabled={!reason}
          onPress={send}
        />
      }
    >
      <Stack.Screen options={{ title: t('report.title') }} />
      <AppText variant="title" accessibilityRole="header">
        {t('report.heading')}
      </AppText>
      <AppText tone="muted">{t('report.intro')}</AppText>
      <Panel padded={false}>
        {REPORT_REASONS.map((option, i) => (
          <RadioRow
            key={option}
            label={t(`report.reasons.${option}`)}
            selected={option === reason}
            divider={i < REPORT_REASONS.length - 1}
            onPress={() => setReason(option)}
          />
        ))}
      </Panel>
      <TextField
        label={t('report.noteLabel')}
        hint={t('report.noteHint')}
        value={note}
        onChangeText={setNote}
        maxLength={REPORT_NOTE_MAX}
        multiline
      />
      {error && <Notice tone="danger">{error}</Notice>}
    </Screen>
  );
}
