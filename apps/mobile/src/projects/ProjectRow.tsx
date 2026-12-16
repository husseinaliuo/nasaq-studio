import type { ProjectStatus, ProjectSummary } from '@nasaq/api';
import { formatDate, t } from '@nasaq/i18n';
import { Link } from 'expo-router';
import { LinkRow, type IconName } from '@/components';

const ICONS: Record<ProjectStatus, IconName> = {
  writing: 'hourglass-top',
  draft: 'movie',
  refused: 'block',
  failed: 'error-outline',
};

/** One scenario in a list: its title (or the idea, before it has one), its state and its day. */
export function ProjectRow({ project }: { project: ProjectSummary }) {
  return (
    <Link href={{ pathname: '/project/[id]', params: { id: project.id } }} asChild>
      <LinkRow
        icon={ICONS[project.status]}
        label={project.title ?? project.idea}
        meta={t('library.row', {
          status: t(`library.status.${project.status}`),
          date: formatDate(new Date(project.createdAt)),
        })}
      />
    </Link>
  );
}
