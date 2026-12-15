import type { LedgerEntry } from '@nasaq/api';
import { formatDateTime, t } from '@nasaq/i18n';
import { Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Screen } from '@/components';
import { useCredits } from '@/credits';
import { colors, radius, space } from '@/theme';

/** The balance and every change to it, newest first. */
export default function CreditsScreen() {
  const credits = useCredits();
  const data = credits.status === 'loading' ? undefined : credits.data;

  return (
    <Screen>
      <Stack.Screen options={{ title: t('credits.title') }} />

      <View style={styles.card}>
        <AppText variant="label">{t('credits.balanceLabel')}</AppText>
        {data ? (
          <AppText variant="title" tone="lapis">
            {t('credits.balanceValue', { count: data.balance })}
          </AppText>
        ) : (
          <ActivityIndicator
            color={colors.lapis}
            accessibilityLabel={t('credits.loading')}
            style={styles.spinner}
          />
        )}
        <AppText variant="small">{t('credits.note')}</AppText>
      </View>

      {credits.status === 'error' && (
        <>
          <Notice tone="danger">{credits.message}</Notice>
          <Button label={t('credits.retry')} variant="secondary" onPress={credits.reload} />
        </>
      )}

      {data && (
        <View style={styles.section}>
          <AppText variant="label" accessibilityRole="header">
            {t('credits.historyTitle')}
          </AppText>
          {data.history.length === 0 ? (
            <AppText variant="muted">{t('credits.empty')}</AppText>
          ) : (
            <View style={styles.list}>
              {data.history.map((entry, i) => (
                <Row key={entry.id} entry={entry} last={i === data.history.length - 1} />
              ))}
            </View>
          )}
        </View>
      )}
    </Screen>
  );
}

function Row({ entry, last }: { entry: LedgerEntry; last: boolean }) {
  const spent = entry.delta < 0;
  const amount = t('credits.delta', {
    sign: spent ? '−' : '+',
    count: Math.abs(entry.delta),
  });
  return (
    <View style={[styles.row, !last && styles.divider]} accessible>
      <View style={styles.rowText}>
        <AppText>{t(`credits.reasons.${entry.reason}`)}</AppText>
        <AppText variant="small">{formatDateTime(Date.parse(entry.createdAt))}</AppText>
      </View>
      <AppText variant="heading" tone={spent ? 'ink' : 'success'} style={styles.amount}>
        {amount}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[2],
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    padding: space[5],
  },
  spinner: { alignSelf: 'flex-start', paddingVertical: space[2] },
  section: { gap: space[3] },
  list: {
    backgroundColor: colors.surfaceRaised,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.card,
    paddingHorizontal: space[4],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[3],
  },
  divider: { borderBottomColor: colors.border, borderBottomWidth: 1 },
  rowText: { flex: 1, gap: space[1] },
  amount: { fontVariant: ['tabular-nums'] },
});
