import type { ProjectStatus, ProjectSummary } from '@nasaq/api';
import { formatDate, t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Badge, Poster, type BadgeTone } from '@/components';
import { colors, gradients } from '@/theme';
import { clock } from '@/video/VideoPlayer';
import sunMark from '../../assets/images/splash-icon.png';

const TONES: Record<ProjectStatus, BadgeTone> = {
  writing: 'working',
  draft: 'draft',
  refused: 'failed',
  failed: 'failed',
};

const BACKDROPS: Record<ProjectStatus, string> = {
  writing: gradients.posterViolet,
  draft: gradients.posterGold,
  refused: gradients.posterRed,
  failed: gradients.posterRed,
};

/**
 * One scenario as a poster: its title (or the idea, before it has one) over a night backdrop lit
 * in the colour of its state, with Utu's sun faint behind, its state as a badge and its day
 * underneath. While it is being written, a spinner turns and a violet line runs at the bottom.
 */
export function ProjectPoster({
  project,
  style,
}: {
  project: ProjectSummary;
  style?: StyleProp<ViewStyle>;
}) {
  const status = t(('library.status.' + project.status) as 'library.status.draft');
  const date = formatDate(new Date(project.createdAt));
  const title = project.title ?? project.idea;
  const writing = project.status === 'writing';
  return (
    <Link href={{ pathname: '/project/[id]', params: { id: project.id } }} asChild>
      <Poster
        accessibilityRole="link"
        accessibilityLabel={t('common.pair', {
          first: title,
          second: t('library.row', { status, date }),
        })}
        backdrop={BACKDROPS[project.status]}
        badge={<Badge label={status} tone={TONES[project.status]} />}
        tag={project.totalSeconds ? clock(project.totalSeconds) : undefined}
        fill={
          <View style={styles.art} pointerEvents="none">
            {writing ? (
              <ActivityIndicator color={colors.secondary} size="large" />
            ) : (
              <Image source={sunMark} style={styles.sun} accessibilityIgnoresInvertColors />
            )}
          </View>
        }
        title={title}
        meta={date}
        footer={
          writing ? (
            <View style={styles.track}>
              <View style={styles.run} />
            </View>
          ) : undefined
        }
        style={StyleSheet.flatten([styles.poster, style])}
      />
    </Link>
  );
}

const styles = StyleSheet.create({
  poster: { aspectRatio: 3 / 4 },
  art: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 48,
  },
  sun: { width: 72, height: 72, opacity: 0.16 },
  track: { height: 3, borderRadius: 2, marginTop: 6, backgroundColor: 'rgba(255,255,255,0.12)' },
  run: { width: '60%', height: 3, borderRadius: 2, backgroundColor: colors.secondary },
});
