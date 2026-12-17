import { t, type MessageKey } from '@nasaq/i18n';
import { useVideoPlayer, VideoView } from 'expo-video';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ImageSourcePropType,
  type ScrollViewInstance,
  type TextInputInstance,
} from 'react-native';
import { AppText, Chip, FilterTabs, Icon, Notice, Poster } from '@/components';
import { useCredits } from '@/credits';
import coffeeClip from '../../../assets/templates/coffee.mp4';
import coffeePicture from '../../../assets/templates/coffee.jpg';
import greetingClip from '../../../assets/templates/greeting.mp4';
import greetingPicture from '../../../assets/templates/greeting.jpg';
import lessonClip from '../../../assets/templates/lesson.mp4';
import lessonPicture from '../../../assets/templates/lesson.jpg';
import restaurantClip from '../../../assets/templates/restaurant.mp4';
import restaurantPicture from '../../../assets/templates/restaurant.jpg';
import { AppHeader } from '@/chrome';
import { ProjectPoster, useProjects } from '@/projects';
import { refreshPreviews } from '@/projects/previewBudget';
import { colors, fontSize, fonts, gradients, radius, shadow, space } from '@/theme';
import { pickShape, ShapePicker, usePickedShape } from '@/video';

type Category = 'reels' | 'ads' | 'edu' | 'events';
type TemplateId = 'restaurant' | 'coffee' | 'lesson' | 'greeting';

/**
 * The ready templates on the home screen. "Try" puts its scenario in the box, to edit. Each
 * card plays its clip, muted and looping, over the whole card: a few seconds cut from a real
 * video made in the app from that template's scenario. Its picture is the clip's first frame,
 * shown until the clip plays.
 */
const TEMPLATES: {
  id: TemplateId;
  category: Category;
  picture: ImageSourcePropType;
  clip: number;
}[] = [
  { id: 'restaurant', category: 'ads', picture: restaurantPicture, clip: restaurantClip },
  { id: 'coffee', category: 'reels', picture: coffeePicture, clip: coffeeClip },
  { id: 'lesson', category: 'edu', picture: lessonPicture, clip: lessonClip },
  { id: 'greeting', category: 'events', picture: greetingPicture, clip: greetingClip },
];
const FILTERS = ['all', 'reels', 'ads', 'edu', 'events'] as const;
const IDEAS = ['one', 'two', 'three'] as const;

/**
 * Home, as in the design: a greeting, the box where they write the idea or the whole scenario
 * with "make the video", and ready Iraqi templates by kind. The newest projects follow.
 */
export default function StartScreen() {
  const router = useRouter();
  const input = useRef<TextInputInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const [text, setText] = useState('');
  const [idea, setIdea] = useState(0);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const credits = useCredits();
  const shape = usePickedShape();
  const list = useProjects();
  const recent = list.status === 'loading' ? [] : (list.projects ?? []).slice(0, RECENT);
  const shown = TEMPLATES.filter((x) => filter === 'all' || x.category === filter);
  const moving = useMoving();

  const make = () => router.push({ pathname: '/new', params: text.trim() ? { text } : {} });
  const inspire = () => {
    setText(t(`start.ideas.${IDEAS[idea % IDEAS.length]!}`));
    setIdea(idea + 1);
  };
  const tryTemplate = (id: TemplateId) => {
    setText(t(`homeTemplates.items.${id}.text`));
    scroll.current?.scrollTo({ y: 0, animated: true });
    input.current?.focus();
  };

  return (
    <View style={styles.page}>
      <ScrollView
        onScroll={refreshPreviews}
        scrollEventThrottle={100}
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hero}>
          <Image
            source={coffeePicture}
            resizeMode="cover"
            style={styles.heroPicture}
            accessibilityIgnoresInvertColors
          />
          <View style={styles.heroShade} pointerEvents="none" />
          <AppHeader overlay />
          <View style={styles.greeting}>
            <View style={styles.kicker}>
              <View style={styles.kickerLine} />
              <AppText variant="meta" style={styles.kickerText} numberOfLines={1}>
                {t('app.tagline')}
              </AppText>
            </View>
            <AppText accessibilityRole="header" style={styles.greetingTitle}>
              {t('start.greeting')}
            </AppText>
            <AppText variant="small" style={styles.greetingBody}>
              {t('start.body')}
            </AppText>
          </View>
        </View>

        <View style={styles.column}>
          <View style={styles.composer}>
            <View style={styles.composerEdge} />
            <View style={styles.heroTop}>
              <AppText nativeID="prompt-label" style={styles.promptLabel}>
                {t('start.promptLabel')}
              </AppText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('start.inspire')}
                onPress={inspire}
                hitSlop={8}
                style={({ pressed }) => [styles.inspire, pressed && styles.inspirePressed]}
              >
                <Icon name="lightbulb" size={15} color={colors.accentGradientStart} />
                <AppText variant="label" style={styles.inspireText}>
                  {t('start.inspire')}
                </AppText>
              </Pressable>
            </View>
            <TextInput
              ref={input}
              accessibilityLabel={t('start.promptLabel')}
              value={text}
              onChangeText={setText}
              placeholder={t('start.promptPlaceholder')}
              placeholderTextColor={colors.inkSubtle}
              selectionColor={colors.accent}
              cursorColor={colors.accent}
              multiline
              textAlignVertical="top"
              style={styles.prompt}
            />
            <View style={styles.shapes}>
              <AppText variant="meta" style={styles.small}>
                {t('start.shapeTitle')}
              </AppText>
              <ShapePicker value={shape} onChange={pickShape} compact />
            </View>
            <View style={styles.heroBottom}>
              <Chip
                icon="record-voice-over"
                label={t('start.dialect')}
                accessibilityLabel={t('start.dialectLabel')}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('start.make')}
                onPress={make}
                style={({ pressed }) => [styles.make, pressed && styles.makePressed]}
              >
                <Icon name="movie-creation" size={20} color={colors.onAccent} />
                <AppText style={styles.makeText}>{t('start.make')}</AppText>
              </Pressable>
            </View>
          </View>

          {credits.status === 'error' && <Notice tone="danger">{credits.message}</Notice>}
        </View>

        <View style={styles.section}>
          <View style={[styles.sectionTop, styles.pad]}>
            <AppText accessibilityRole="header" style={styles.sectionTitle}>
              {t('start.templatesTitle')}
            </AppText>
            <AppText variant="meta" style={styles.small}>
              {t('start.templatesCount', { count: TEMPLATES.length })}
            </AppText>
          </View>
          <FilterTabs
            accessibilityLabel={t('start.filters')}
            value={filter}
            onChange={setFilter}
            options={FILTERS.map((f) => ({ key: f, label: t(`homeTemplates.categories.${f}`) }))}
          />
          <ScrollView
            onScroll={refreshPreviews}
            scrollEventThrottle={100}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.rail}
          >
            {shown.map((x) => (
              <TemplateCard
                key={x.id}
                {...x}
                number={TEMPLATES.indexOf(x) + 1}
                moving={moving}
                onTry={() => tryTemplate(x.id)}
              />
            ))}
          </ScrollView>
        </View>

        {recent.length > 0 && (
          <View style={styles.section}>
            <View style={[styles.sectionTop, styles.pad]}>
              <AppText accessibilityRole="header" style={styles.sectionTitle}>
                {t('start.recentTitle')}
              </AppText>
              {list.status !== 'loading' && (list.projects?.length ?? 0) > RECENT && (
                <Link href="/library" asChild>
                  <Pressable accessibilityRole="link" hitSlop={8} style={styles.all}>
                    <AppText variant="meta" style={styles.small}>
                      {t('start.allLink')}
                    </AppText>
                    <Icon name="chevron-left" size={16} color={colors.inkMuted} />
                  </Pressable>
                </Link>
              )}
            </View>
            <ScrollView
              onScroll={refreshPreviews}
              scrollEventThrottle={100}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rail}
            >
              {recent.map((p) => (
                <ProjectPoster key={p.id} project={p} style={styles.recent} />
              ))}
            </ScrollView>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function TemplateCard({
  id,
  category,
  picture,
  clip,
  number,
  moving,
  onTry,
}: {
  id: TemplateId;
  category: Category;
  picture: ImageSourcePropType;
  clip: number;
  number: number;
  moving: boolean;
  onTry: () => void;
}) {
  const key = (k: 'name' | 'length') => `homeTemplates.items.${id}.${k}` as MessageKey;
  const name = t(key('name'));
  return (
    <Poster
      accessibilityRole="button"
      accessibilityLabel={t('start.tryLabel', { name })}
      onPress={onTry}
      style={styles.card}
      fill={
        <>
          <Image
            source={picture}
            resizeMode="cover"
            style={StyleSheet.absoluteFill}
            accessibilityIgnoresInvertColors
            testID={`template-picture-${id}`}
          />
          <TemplateClip id={id} clip={clip} playing={moving} />
        </>
      }
      number={String(number).padStart(2, '0')}
      tag={t(key('length'))}
      kicker={t('homeTemplates.meta', { category: t(`homeTemplates.categories.${category}`) })}
      title={name}
      footer={
        <View style={styles.try}>
          <Icon name="auto-fix-high" size={13} color={colors.onAccent} />
          <AppText style={styles.tryText}>{t('start.try')}</AppText>
        </View>
      }
    />
  );
}

/**
 * A template's clip, over its picture: muted, looping, never a control of its own, so a press
 * still goes to the card. It shows once its first frame is ready, so the card never flashes
 * black, and it stops while it should not move.
 */
function TemplateClip({ id, clip, playing }: { id: TemplateId; clip: number; playing: boolean }) {
  const player = useVideoPlayer(clip, (p) => {
    p.loop = true;
    p.muted = true;
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (playing) player.play();
    else player.pause();
  }, [player, playing]);

  useEffect(() => {
    const sub = player.addListener('statusChange', ({ status }) =>
      setReady(status === 'readyToPlay'),
    );
    return () => sub.remove();
  }, [player]);

  return (
    <View
      style={[StyleSheet.absoluteFill, !ready && styles.hidden]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      testID={`template-clip-${id}`}
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        testID={`template-video-${id}`}
      />
    </View>
  );
}

/**
 * Whether the template clips may move now: only while home is on the screen, and never when
 * the phone asks for less motion.
 */
function useMoving() {
  const [focused, setFocused] = useState(false);
  const [calm, setCalm] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => alive && setCalm(on));
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return focused && !calm;
}

/** How many of the newest projects the home screen shows; the rest are in My projects. */
const RECENT = 3;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surface },
  content: { paddingBottom: space[7], gap: space[5] },
  pad: { paddingHorizontal: space[4] },
  column: {
    width: '100%',
    maxWidth: 608,
    alignSelf: 'center',
    gap: space[4],
    paddingHorizontal: space[4],
  },
  hero: { minHeight: 320, justifyContent: 'flex-end', marginBottom: -space[7] },
  heroPicture: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
  heroShade: { ...StyleSheet.absoluteFill, backgroundImage: gradients.hero },
  greeting: {
    paddingHorizontal: space[5],
    paddingTop: 120,
    paddingBottom: space[7] + space[3],
    gap: 2,
  },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  kickerLine: { width: 22, height: 2, backgroundColor: colors.accent },
  kickerText: { color: colors.accentGradientStart, fontFamily: fonts.medium, flexShrink: 1 },
  greetingTitle: {
    fontFamily: fonts.displayHeavy,
    fontSize: 34,
    lineHeight: 46,
    color: colors.ink,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 16,
  },
  greetingBody: { color: '#ddd8cd', fontSize: 13, lineHeight: 21 },
  composer: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[3],
    overflow: 'hidden',
    ...shadow,
    shadowOpacity: 0.6,
    shadowRadius: 24,
  },
  composerEdge: {
    position: 'absolute',
    top: space[4],
    bottom: space[4],
    start: 0,
    width: 3,
    borderRadius: 2,
    backgroundImage: gradients.gold,
    backgroundColor: colors.accent,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  promptLabel: { fontFamily: fonts.medium, fontSize: fontSize.sm, lineHeight: 22 },
  inspire: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.accentSoft,
  },
  inspirePressed: { backgroundColor: colors.surfaceContainer },
  inspireText: { color: colors.accentGradientStart, fontSize: fontSize.xs, lineHeight: 20 },
  small: { fontSize: fontSize.xs, lineHeight: 20, color: colors.inkMuted },
  prompt: {
    minHeight: 88,
    padding: space[3],
    borderRadius: radius.control,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: fontSize.md,
    lineHeight: 24,
  },
  shapes: { gap: space[1] },
  heroBottom: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingTop: space[3],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  make: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: space[5],
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
    backgroundImage: gradients.gold,
    shadowColor: colors.accent,
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  makePressed: { backgroundColor: colors.accentStrong, backgroundImage: undefined },
  makeText: { fontFamily: fonts.displayBold, fontSize: 16, lineHeight: 24, color: colors.onAccent },
  section: { gap: space[3] },
  sectionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 30 },
  all: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  rail: { gap: space[3], paddingHorizontal: space[4], paddingTop: space[1] },
  card: { width: 150, height: 228 },
  recent: { width: 150 },
  try: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 6,
    paddingHorizontal: space[2],
    borderRadius: 7,
    backgroundColor: colors.accent,
  },
  tryText: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 22, color: colors.onAccent },
  hidden: { opacity: 0 },
});
