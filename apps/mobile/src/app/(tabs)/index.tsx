import { t, type MessageKey } from '@nasaq/i18n';
import { Link, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import {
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
import { AppText, Button, Chip, Icon, LinkRow, Notice, Panel } from '@/components';
import { useCredits } from '@/credits';
import coffeePicture from '../../../assets/templates/coffee.jpg';
import greetingPicture from '../../../assets/templates/greeting.jpg';
import lessonPicture from '../../../assets/templates/lesson.jpg';
import restaurantPicture from '../../../assets/templates/restaurant.jpg';
import { AppHeader } from '@/chrome';
import { ProjectRow, useProjects } from '@/projects';
import { colors, fontSize, fonts, radius, shadow, space } from '@/theme';
import { pickShape, ShapePicker, usePickedShape } from '@/video';

type Category = 'reels' | 'ads' | 'edu' | 'events';
type TemplateId = 'restaurant' | 'coffee' | 'lesson' | 'greeting';

/**
 * The ready templates on the home screen. "Try" puts its scenario in the box, to edit. Each
 * picture was drawn for its template; the drawings are in assets/templates/source.
 */
const TEMPLATES: { id: TemplateId; category: Category; picture: ImageSourcePropType }[] = [
  {
    id: 'restaurant',
    category: 'ads',
    picture: restaurantPicture,
  },
  { id: 'coffee', category: 'reels', picture: coffeePicture },
  { id: 'lesson', category: 'edu', picture: lessonPicture },
  {
    id: 'greeting',
    category: 'events',
    picture: greetingPicture,
  },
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
      <AppHeader />
      <ScrollView
        ref={scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.column}>
          <View style={styles.greeting}>
            <AppText variant="title" accessibilityRole="header">
              {t('start.greeting')}
            </AppText>
            <AppText variant="small">{t('start.body')}</AppText>
          </View>

          {credits.status === 'error' && <Notice tone="danger">{credits.message}</Notice>}

          <View style={styles.hero}>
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
                <Icon name="lightbulb" size={16} color={colors.accent} />
                <AppText variant="label" tone="accent" style={styles.small}>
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
              <AppText variant="label" style={styles.small}>
                {t('start.shapeTitle')}
              </AppText>
              <ShapePicker value={shape} onChange={pickShape} compact />
            </View>
            <View style={styles.heroBottom}>
              <View style={styles.chips}>
                <Chip
                  icon="record-voice-over"
                  label={t('start.dialect')}
                  accessibilityLabel={t('start.dialectLabel')}
                />
              </View>
              <View style={styles.makeWrap}>
                <Button label={t('start.make')} icon="movie-creation" onPress={make} />
              </View>
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.sectionTop}>
              <AppText variant="heading" accessibilityRole="header">
                {t('start.templatesTitle')}
              </AppText>
              <AppText variant="label" style={styles.small}>
                {t('start.templatesCount', { count: TEMPLATES.length })}
              </AppText>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityLabel={t('start.filters')}
              contentContainerStyle={styles.filters}
            >
              {FILTERS.map((f) => (
                <Chip
                  key={f}
                  label={t(`homeTemplates.categories.${f}`)}
                  selected={filter === f}
                  onPress={() => setFilter(f)}
                />
              ))}
            </ScrollView>
            <View style={styles.grid}>
              {shown.map((x) => (
                <TemplateCard key={x.id} {...x} onTry={() => tryTemplate(x.id)} />
              ))}
            </View>
          </View>

          {recent.length > 0 && (
            <View style={styles.section}>
              <AppText variant="heading" accessibilityRole="header">
                {t('start.recentTitle')}
              </AppText>
              <Panel padded={false}>
                {recent.map((p) => (
                  <ProjectRow key={p.id} project={p} />
                ))}
                {list.status !== 'loading' && (list.projects?.length ?? 0) > RECENT && (
                  <Link href="/library" asChild>
                    <LinkRow label={t('start.allLink')} />
                  </Link>
                )}
              </Panel>
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function TemplateCard({
  id,
  category,
  picture,
  onTry,
}: {
  id: TemplateId;
  category: Category;
  picture: ImageSourcePropType;
  onTry: () => void;
}) {
  const key = (k: 'name' | 'length') => `homeTemplates.items.${id}.${k}` as MessageKey;
  const name = t(key('name'));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('start.tryLabel', { name })}
      onPress={onTry}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
    >
      <View style={styles.thumb}>
        <Image
          source={picture}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
          accessibilityIgnoresInvertColors
          testID={`template-picture-${id}`}
        />
        <View style={styles.length}>
          <AppText variant="mono" style={styles.lengthText}>
            {t(key('length'))}
          </AppText>
        </View>
      </View>
      <View style={styles.cardText}>
        <AppText style={styles.cardName} numberOfLines={2}>
          {name}
        </AppText>
        <AppText variant="meta" style={styles.cardMeta} numberOfLines={1}>
          {t('homeTemplates.meta', { category: t(`homeTemplates.categories.${category}`) })}
        </AppText>
        <View style={styles.try}>
          <AppText variant="label" tone="accent" style={styles.small}>
            {t('start.try')}
          </AppText>
          <Icon name="arrow-back" size={16} color={colors.accent} />
        </View>
      </View>
    </Pressable>
  );
}

/** How many of the newest projects the home screen shows; the rest are in My projects. */
const RECENT = 3;

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: space[4], paddingTop: space[4], paddingBottom: space[6] },
  column: { width: '100%', maxWidth: 608, alignSelf: 'center', gap: space[5] },
  greeting: { gap: space[1] },
  hero: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[4],
    gap: space[4],
    ...shadow,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  promptLabel: { fontFamily: fonts.medium, fontSize: fontSize.sm, lineHeight: 20 },
  inspire: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: 10,
    paddingVertical: space[1],
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceHigh,
  },
  inspirePressed: { backgroundColor: colors.surfaceContainer },
  small: { fontSize: fontSize.xs, lineHeight: 20 },
  prompt: {
    minHeight: 96,
    padding: space[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceHigh,
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: fontSize.md,
    lineHeight: 24,
  },
  shapes: { gap: space[2] },
  heroBottom: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  chips: { flexDirection: 'row', gap: space[2], flexWrap: 'wrap' },
  makeWrap: { flexGrow: 1, alignItems: 'flex-end' },
  section: { gap: space[4] },
  sectionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  filters: { gap: space[2], paddingBottom: space[1] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  card: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space[2],
    gap: space[2],
    ...shadow,
  },
  cardPressed: { backgroundColor: colors.surfaceHigh },
  thumb: {
    width: '100%',
    aspectRatio: 9 / 13,
    maxHeight: 192,
    borderRadius: radius.control,
    backgroundColor: colors.surfaceContainer,
    overflow: 'hidden',
  },
  length: {
    position: 'absolute',
    bottom: space[2],
    end: space[2],
    paddingHorizontal: space[2],
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.inverseSurface,
  },
  lengthText: { color: colors.inverseInk, fontSize: 11, lineHeight: 14 },
  cardText: { paddingHorizontal: space[1], paddingBottom: space[1], gap: space[1], flex: 1 },
  cardName: { fontFamily: fonts.medium, fontSize: fontSize.sm, lineHeight: 20 },
  cardMeta: { color: colors.inkMuted },
  try: { flexDirection: 'row', alignItems: 'center', gap: space[1], paddingTop: space[1] },
});
