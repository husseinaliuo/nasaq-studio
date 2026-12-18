import type { LedgerEntry } from '@nasaq/api';
import { formatDateTime, t } from '@nasaq/i18n';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Button, Icon, Notice, PageTitle, type IconName } from '@/components';
import { useCredits } from '@/credits';
import { useIap, type PackView } from '@/iap';
import { colors, fonts, gradients, radius, space } from '@/theme';
import sunMark from '../../../assets/images/splash-icon.png';

const REASON_ICONS: Record<LedgerEntry['reason'], IconName> = {
  trial: 'card-giftcard',
  hold: 'movie-creation',
  settle: 'receipt-long',
  release: 'replay',
  grant: 'add-card',
  purchase: 'shopping-bag',
  refund: 'replay',
};

const HOW = ['see', 'hold', 'refund', 'scenario'] as const;
const FAST_VIDEO_CREDITS_AVG = 15;

/**
 * The balance on a cinema ticket (perforated edges, Utu's sun faint behind the number),
 * consumable credit packs for Apple App Store and Google Play, every change newest first,
 * and how credits work in four numbered lines.
 */
export default function CreditsScreen() {
  const insets = useSafeAreaInsets();
  const credits = useCredits();
  const iap = useIap(credits.reload);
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

      <View style={styles.section}>
        <AppText accessibilityRole="header" style={styles.sectionTitle}>
          {t('credits.packsTitle')}
        </AppText>
        <AppText variant="small" style={styles.packsSubtitle}>
          {t('credits.packsSubtitle')}
        </AppText>
        {iap.notice && <Notice tone={iap.notice.tone}>{iap.notice.message}</Notice>}
        <View style={styles.packList}>
          {iap.packs.map((pack) => (
            <PackCard
              key={pack.id}
              pack={pack}
              buying={iap.buyingPackId === pack.id}
              disabled={iap.buyingPackId !== null}
              onBuy={() => void iap.buy(pack)}
            />
          ))}
        </View>
        {!iap.storeReady && (
          <AppText variant="meta" style={styles.previewHint}>
            {t('credits.iap.previewNotice')}
          </AppText>
        )}
      </View>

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

function PackCard({
  pack,
  buying,
  disabled,
  onBuy,
}: {
  pack: PackView;
  buying: boolean;
  disabled: boolean;
  onBuy: () => void;
}) {
  const highlighted = pack.badge === 'popular';
  const videosApprox = Math.max(1, Math.round(pack.credits / FAST_VIDEO_CREDITS_AVG));
  return (
    <View style={[styles.packCard, highlighted && styles.packCardHighlighted]}>
      <View style={styles.packInfo}>
        <View style={styles.packHeader}>
          <AppText style={styles.packCredits}>
            {t('credits.packCredits', { count: pack.credits })}
          </AppText>
          {pack.badge && (
            <View
              style={[
                styles.packBadge,
                pack.badge === 'popular' ? styles.packBadgeGold : styles.packBadgeViolet,
              ]}
            >
              <AppText
                variant="meta"
                style={
                  pack.badge === 'popular' ? styles.packBadgeGoldText : styles.packBadgeVioletText
                }
              >
                {t(`credits.badges.${pack.badge}`)}
              </AppText>
            </View>
          )}
        </View>
        <AppText variant="meta" style={styles.packHint}>
          {t('credits.packVideosHint', { count: videosApprox })}
        </AppText>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled, busy: buying }}
        disabled={disabled}
        onPress={onBuy}
        style={({ pressed }) => [
          styles.buyButton,
          pressed && styles.buyButtonPressed,
          disabled && styles.buyButtonDisabled,
        ]}
      >
        {buying ? (
          <ActivityIndicator color={colors.onAccent} size="small" />
        ) : (
          <AppText style={styles.buyButtonText}>
            {t('credits.packBuy', { price: pack.displayPrice })}
          </AppText>
        )}
      </Pressable>
    </View>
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
          {entry.item === 'scenario' &&
          entry.reason !== 'trial' &&
          entry.reason !== 'grant' &&
          entry.reason !== 'purchase' &&
          entry.reason !== 'refund'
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
  content: { paddingHorizontal: space[4], paddingBottom: space[8], gap: space[6] },
  ticket: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: radius.poster,
    borderWidth: 1,
    borderColor: 'rgba(245,183,62,0.35)',
    backgroundColor: colors.surfaceRaised,
    experimental_backgroundImage: gradients.ticket,
    minHeight: 176,
    paddingHorizontal: space[6],
    paddingVertical: space[5],
  },
  watermark: {
    position: 'absolute',
    end: -42,
    top: -42,
    width: 196,
    height: 196,
    opacity: 0.14,
  },
  perforation: {
    position: 'absolute',
    top: space[3],
    bottom: space[3],
    justifyContent: 'space-between',
  },
  holesStart: { start: -5 },
  holesEnd: { end: -5 },
  hole: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.surface },
  ticketBody: {
    flex: 1,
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
  section: { gap: space[2] },
  sectionTitle: { fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 30 },
  packsSubtitle: { color: colors.inkMuted },
  packList: { gap: space[3], marginTop: space[1] },
  packCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    padding: space[4],
    borderRadius: radius.poster,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceRaised,
  },
  packCardHighlighted: {
    borderColor: 'rgba(245,183,62,0.35)',
  },
  packInfo: { flex: 1, gap: space[1] },
  packHeader: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexWrap: 'wrap' },
  packCredits: { fontFamily: fonts.displayBold, fontSize: 18, lineHeight: 26, color: colors.ink },
  packBadge: {
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.chip,
  },
  packBadgeGold: { backgroundColor: colors.accentSoft },
  packBadgeGoldText: {
    color: colors.accent,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
  },
  packBadgeViolet: { backgroundColor: 'rgba(139,123,255,0.18)' },
  packBadgeVioletText: { color: '#b4a9ff', fontFamily: fonts.medium, fontSize: 11, lineHeight: 16 },
  packHint: { color: colors.inkMuted },
  buyButton: {
    minWidth: 108,
    minHeight: 44,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.chip,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyButtonPressed: { opacity: 0.85 },
  buyButtonDisabled: { opacity: 0.5 },
  buyButtonText: {
    color: colors.onAccent,
    fontFamily: fonts.displayBold,
    fontSize: 14,
    lineHeight: 20,
  },
  previewHint: { color: colors.inkMuted, marginTop: space[1] },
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
