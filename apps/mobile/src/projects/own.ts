import type { OwnProblem } from '@nasaq/api';
import { t } from '@nasaq/i18n';

const oneDecimal = (n: number) => Math.round(n * 10) / 10;

/** What the server found wrong with a scenario the user wrote, in their words. */
export function ownProblemMessage(p: OwnProblem): string {
  return t(`project.ownProblems.${p.code}`, {
    min: p.min ?? 0,
    max: (p.code === 'LINE_TOO_LONG' ? p.maxWords : p.max) ?? 0,
    needs: oneDecimal(p.needsSeconds ?? 0),
    seconds: p.seconds ?? 0,
  });
}
