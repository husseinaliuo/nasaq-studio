import type { LedgerEntry } from '@nasaq/api';
import { formatDateTime, t } from '@nasaq/i18n';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { AppText, Button, Notice, Panel, Screen } from '@/components';
import { useCredits } from '@/credits';
import { colors, space } from '@/theme';

/** The balance in large type, how credits work in three lines, and every change, newest first. */
export default function CreditsScreen() {
  const credits = useCredits();
  const data = credits.status === 'loading' ? undefined : credits.data;

  return (
    <Screen edges={[]}>
      <View style={styles.hero}>
        <AppText variant="label">{t('credits.balanceLabel')}</AppText>
        {data ? (
          <AppText variant="display" accessibilityRole="header">
            {t('credits.balanceValue', { count: data.balance })}
          </AppText>
        ) : (
          <ActivityIndicator
            color={colors.inkMuted}
            accessibilityLabel={t('credits.loading')}
            style={styles.spinner}
          />
        )}
      </View>

      {credits.status === 'error' && (
        <>
          <Notice tone="danger">{credits.message}</Notice>
          <Button label={t('credits.retry')} variant="secondary" onPress={credits.reload} />
        </>
      )}

      <View style={styles.section}>
        <AppText variant="label" accessibilityRole="header">
          {t('credits.howTitle')}
        </AppText>
        <Panel>
          <AppText>{t('credits.how.see')}</AppText>
          <AppText>{t('credits.how.hold')}</AppText>
          <AppText>{t('credits.how.refund')}</AppText>
          <AppText>{t('credits.how.scenario')}</AppText>
        </Panel>
      </View>

      {data && (
        <View style={styles.section}>
          <AppText variant="label" accessibilityRole="header">
            {t('credits.historyTitle')}
          </AppText>
          {data.history.length === 0 ? (
            <AppText variant="muted">{t('credits.empty')}</AppText>
          ) : (
            <Panel>
              {data.history.map((entry) => (
                <Row key={entry.id} entry={entry} />
              ))}
            </Panel>
          )}
        </View>
      )}
    </Screen>
  );
}

function Row({ entry }: { entry: LedgerEntry }) {
  const spent = entry.delta < 0;
  const amount = t('credits.delta', {
    sign: spent ? '−' : '+',
    count: Math.abs(entry.delta),
  });
  return (
    <View style={styles.row} accessible>
      <View style={styles.rowText}>
        <AppText>
          {entry.item === 'scenario' && entry.reason !== 'trial' && entry.reason !== 'grant'
            ? t(`credits.reasonsScenario.${entry.reason}`)
            : t(`credits.reasons.${entry.reason}`)}
        </AppText>
        <AppText variant="meta">{formatDateTime(Date.parse(entry.createdAt))}</AppText>
      </View>
      <AppText variant="heading" tone={spent ? 'ink' : 'success'} style={styles.amount}>
        {amount}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { gap: space[1], paddingTop: space[4], paddingBottom: space[2] },
  spinner: { alignSelf: 'flex-start', paddingVertical: space[4] },
  section: { gap: space[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3] },
  rowText: { flex: 1, gap: space[1] },
  amount: { fontVariant: ['tabular-nums'] },
});
