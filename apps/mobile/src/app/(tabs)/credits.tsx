import type { LedgerEntry } from '@nasaq/api';
import { formatDateTime, t } from '@nasaq/i18n';
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, Icon, Notice, PageTitle, type IconName } from '@/components';
import { useCredits } from '@/credits';
import { colors, fonts, gradients, radius, space } from '@/theme';
import sunMark from '../../../assets/images/splash-icon.png';

const REASON_ICONS: Record<LedgerEntry['reason'], IconName> = {
  trial: 'card-giftcard',
  hold: 'movie-creation',
  settle: 'receipt-long',
  release: 'replay',
  grant: 'add-card',
};

const HOW = ['see', 'hold', 'refund', 'scenario'] as const;

/**
 * The balance on a cinema ticket (perforated edges, Utu's sun faint behind the number), every
 * change newest first, and how credits work in four numbered lines.
 */
export default function CreditsScreen() {
  const insets = useSafeAreaInsets();
  const credits = useCredits();
  const data = credits.status === 'loading' ? undefined : credits.data;

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space[3] }]}
    >
      <PageTitle title={t('credits.title')} back />

      <View style={styles.ticket}>
        <Image source={sunMark} style={styles.watermark} accessibilityIgnoresInvertColors />
        <Perforation side="start" />
        <Perforation side="end" />
        <View style={styles.ticketBody}>
          <View style={styles.ticketLabel}>
            <Icon name="bolt" size={16} color={colors.accentGradientStart} />
            <AppText variant="label" style={styles.ticketLabelText}>
              {t('credits.balanceLabel')}
            </AppText>
          </View>
          {data ? (
            <AppText accessibilityRole="header" style={styles.balance}>
              {t('credits.balanceValue', { count: data.balance })}
            </AppText>
          ) : (
            <ActivityIndicator
              color={colors.accent}
              accessibilityLabel={t('credits.loading')}
              style={styles.spinner}
            />
          )}
          <View style={styles.ticketFoot}>
            <AppText variant="meta" style={styles.ticketFootText}>
              {t('start.tagline')}
            </AppText>
            <AppText variant="meta" style={styles.ticketBrand}>
              {t('app.name')}
            </AppText>
          </View>
        </View>
      </View>

      {credits.status === 'error' && (
        <>
          <Notice tone="danger">{credits.message}</Notice>
          <Button label={t('credits.retry')} variant="secondary" onPress={credits.reload} />
        </>
      )}

      {data && (
        <View style={styles.section}>
          <AppText accessibilityRole="header" style={styles.sectionTitle}>
            {t('credits.historyTitle')}
          </AppText>
          {data.history.length === 0 ? (
            <AppText variant="muted">{t('credits.empty')}</AppText>
          ) : (
            <View>
              {data.history.map((entry) => (
                <Row key={entry.id} entry={entry} />
              ))}
            </View>
          )}
        </View>
      )}

      <View style={styles.how}>
        <View style={styles.howTitle}>
          <Icon name="info-outline" size={18} color={colors.accent} />
          <AppText accessibilityRole="header" style={styles.howTitleText}>
            {t('credits.howTitle')}
          </AppText>
        </View>
        {HOW.map((k, i) => (
          <View key={k} style={styles.howRow}>
            <AppText variant="mono" style={styles.howNumber}>
              {String(i + 1).padStart(2, '0')}
            </AppText>
            <AppText variant="small" style={styles.howText}>
              {t(('credits.how.' + k) as 'credits.how.see')}
            </AppText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

/** The punched holes down one edge of the ticket. */
function Perforation({ side }: { side: 'start' | 'end' }) {
  return (
    <View style={[styles.perforation, side === 'start' ? styles.holesStart : styles.holesEnd]}>
      {Array.from({ length: 11 }, (_, i) => (
        <View key={i} style={styles.hole} />
      ))}
    </View>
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
      <View style={styles.rowIcon}>
        <Icon
          name={REASON_ICONS[entry.reason] ?? 'bolt'}
          size={18}
          color={spent ? colors.ink : colors.success}
        />
      </View>
      <View style={styles.rowText}>
        <AppText style={styles.rowTitle}>
          {entry.item === 'scenario' && entry.reason !== 'trial' && entry.reason !== 'grant'
            ? t(`credits.reasonsScenario.${entry.reason}`)
            : t(`credits.reasons.${entry.reason}`)}
        </AppText>
        <AppText variant="meta">{formatDateTime(Date.parse(entry.createdAt))}</AppText>
      </View>
      <AppText
        variant="mono"
        style={[styles.amount, { color: spent ? colors.ink : colors.success }]}
      >
        {amount}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: space[4], paddingBottom: space[7], gap: space[5] },
  ticket: {
    minHeight: 196,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(245,183,62,0.3)',
    backgroundColor: colors.surfaceRaised,
    backgroundImage: gradients.ticket,
    overflow: 'hidden',
  },
  watermark: { position: 'absolute', end: -36, top: -36, width: 230, height: 230, opacity: 0.12 },
  perforation: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    width: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  holesStart: { start: 6 },
  holesEnd: { end: 6 },
  hole: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.surface },
  ticketBody: {
    flex: 1,
    paddingVertical: space[5],
    paddingHorizontal: space[6],
    justifyContent: 'space-between',
    gap: space[2],
  },
  ticketLabel: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  ticketLabelText: { color: '#ddd8cd', fontSize: 13, lineHeight: 20 },
  balance: {
    fontFamily: fonts.displayHeavy,
    fontSize: 56,
    lineHeight: 76,
    color: colors.accentGradientStart,
    textShadowColor: 'rgba(224,138,30,0.45)',
    textShadowRadius: 18,
  },
  spinner: { alignSelf: 'flex-start', paddingVertical: space[5] },
  ticketFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  ticketFootText: { color: colors.inkMuted },
  ticketBrand: { color: colors.accentGradientStart, fontFamily: fonts.displayBold },
  section: { gap: space[1] },
  sectionTitle: { fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 30 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.chip,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 22 },
  amount: { fontSize: 15, lineHeight: 22 },
  how: {
    gap: space[2],
    padding: space[4],
    borderRadius: radius.poster,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  howTitle: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  howTitleText: { fontFamily: fonts.displayBold, fontSize: 16, lineHeight: 26 },
  howRow: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  howNumber: { color: colors.accent, fontSize: 11, lineHeight: 22 },
  howText: { flex: 1, color: colors.inkMuted },
});
