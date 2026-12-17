import type { AspectRatio } from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { cx } from '@nasaq/ui';
import { useId } from 'react';

/** The three shapes a video can have, in the order they are offered. */
export const SHAPES: { ratio: AspectRatio; key: 'tall' | 'square' | 'wide' }[] = [
  { ratio: '9:16', key: 'tall' },
  { ratio: '1:1', key: 'square' },
  { ratio: '16:9', key: 'wide' },
];

export const shapeOf = (ratio: AspectRatio = '9:16') =>
  SHAPES.find((s) => s.ratio === ratio) ?? SHAPES[0]!;

/** "Tall 9:16": the shape a video was made at. */
export const shapeLabel = (ratio: AspectRatio = '9:16') => {
  const shape = shapeOf(ratio);
  return t('shapes.chip', { name: t(`shapes.${shape.key}.name`), ratio: shape.ratio });
};

/**
 * The video's shape: tall for reels and stories, square for posts, or wide for YouTube. Each
 * option shows its frame, its name and its ratio; the picked one is crimson. Real radio
 * buttons, so the arrow keys move between them.
 */
export function ShapePicker({
  value,
  onChange,
  legend,
  compact = false,
  disabled = false,
}: {
  value: AspectRatio;
  onChange: (ratio: AspectRatio) => void;
  legend: string;
  /** On the home page: name and ratio only, without what it suits. */
  compact?: boolean;
  disabled?: boolean;
}) {
  const group = useId();
  return (
    <fieldset className={cx('shapes', compact && 'shapes--compact')} disabled={disabled}>
      <legend className="shapes__legend">{legend}</legend>
      <div className="shapes__options">
        {SHAPES.map((shape) => {
          const on = shape.ratio === value;
          const name = t(`shapes.${shape.key}.name`);
          const use = t(`shapes.${shape.key}.use`);
          return (
            <label key={shape.ratio} className={cx('shape', on && 'shape--on')}>
              <input
                type="radio"
                name={group}
                value={shape.ratio}
                checked={on}
                onChange={() => onChange(shape.ratio)}
                aria-label={t('shapes.option', { name, ratio: shape.ratio, use })}
                className="shape__input"
              />
              <span className={`shape__frame shape__frame--${shape.key}`} aria-hidden="true" />
              <span className="shape__words" aria-hidden="true">
                <span className="shape__name">{name}</span>
                <span className="shape__ratio" dir="ltr">
                  {shape.ratio}
                </span>
              </span>
              {!compact && (
                <span className="shape__use" aria-hidden="true">
                  {use}
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
