import {
  fushaIn,
  OWN_DESCRIPTION_MAX,
  OWN_NAME_MAX,
  OWN_PLACE_MAX,
  TEMPLATE_OWN_LINES,
  type TemplateId,
} from '@nasaq/api';
import { t } from '@nasaq/i18n';
import { StyleSheet, View } from 'react-native';
import { VoicePicker } from '@/characters';
import { AppText, Button, Choices, Notice, Panel, TextField } from '@/components';
import { space } from '@/theme';
import { type DraftLine, type OwnDraft, type ProblemPlace } from './own';

export interface PlacedProblem {
  place: ProblemPlace;
  message: string;
}

const LINE_MAX_CHARS = 200;

/** The fresh characters for the free slots, the place and the lines of a scenario the user writes. */
export function OwnFields({
  templateId,
  castMax,
  savedCount,
  speakers,
  draft,
  onChange,
  problems,
  busy,
}: {
  templateId: TemplateId;
  castMax: number;
  /** Saved characters picked; the slots after them are typed in. */
  savedCount: number;
  /** The names of the characters, in order, for "who says it". */
  speakers: string[];
  draft: OwnDraft;
  onChange: (draft: OwnDraft) => void;
  problems: PlacedProblem[];
  busy: boolean;
}) {
  const limits = TEMPLATE_OWN_LINES[templateId];
  const under = (match: (p: ProblemPlace) => boolean) =>
    problems.find((p) => match(p.place))?.message ?? null;
  const setFresh = (slot: number, change: Partial<OwnDraft['fresh'][number]>) =>
    onChange({
      ...draft,
      fresh: draft.fresh.map((c, i) => (i === slot ? { ...c, ...change } : c)),
    });
  const setLine = (key: number, change: Partial<DraftLine>) =>
    onChange({
      ...draft,
      lines: draft.lines.map((l) => (l.key === key ? { ...l, ...change } : l)),
    });
  const addLine = () => {
    const key = Math.max(-1, ...draft.lines.map((l) => l.key)) + 1;
    const last = draft.lines[draft.lines.length - 1];
    // The next line goes to the other character, as a conversation does.
    const speaker: 0 | 1 = last?.speaker === 0 && speakers.length > 1 ? 1 : 0;
    onChange({ ...draft, lines: [...draft.lines, { key, speaker, text: '' }] });
  };
  const removeLine = (key: number) =>
    onChange({ ...draft, lines: draft.lines.filter((l) => l.key !== key) });

  const freeSlots = Math.max(0, castMax - savedCount);
  const castProblem = under((p) => p.field === 'characters');
  const linesProblem = under((p) => p.field === 'lines');
  const freshLabel = (slot: number) =>
    castMax === 1
      ? t('own.nameOnly')
      : savedCount + slot === 0
        ? t('own.nameFirst')
        : t('own.nameSecond');

  return (
    <>
      {draft.fresh.slice(0, freeSlots).map((c, slot) => (
        <View key={slot} style={styles.group}>
          <TextField
            label={freshLabel(slot)}
            error={under((p) => p.field === 'fresh' && p.slot === slot)}
            value={c.name}
            onChangeText={(name) => setFresh(slot, { name })}
            maxLength={OWN_NAME_MAX + 10}
            editable={!busy}
            returnKeyType="next"
          />
          <TextField
            label={t('own.descriptionLabel')}
            hint={t('own.descriptionHint')}
            value={c.description}
            onChangeText={(description) => setFresh(slot, { description })}
            maxLength={OWN_DESCRIPTION_MAX + 20}
            editable={!busy}
          />
          <VoicePicker
            value={c.voiceId}
            onChange={(voiceId) => setFresh(slot, { voiceId })}
            disabled={busy}
          />
        </View>
      ))}
      {castProblem && <Notice tone="danger">{castProblem}</Notice>}

      <TextField
        label={t('own.placeLabel')}
        hint={t('own.placeHint')}
        error={under((p) => p.field === 'place')}
        value={draft.place}
        onChangeText={(place) => onChange({ ...draft, place })}
        maxLength={OWN_PLACE_MAX + 20}
        editable={!busy}
      />

      <View style={styles.group}>
        <AppText variant="label" accessibilityRole="header">
          {t('own.linesTitle')}
        </AppText>
        <AppText variant="small">{t('own.linesHint', limits)}</AppText>
      </View>
      {draft.lines.map((line, i) => {
        const n = i + 1;
        // A tip, never a block: the video says the line as written, so fusha comes out as fusha.
        const fusha = fushaIn(line.text)[0];
        return (
          <Panel key={line.key}>
            <View style={styles.group}>
              {speakers.length > 1 && (
                <View style={styles.group}>
                  <AppText variant="small">{t('own.speakerLabel', { n })}</AppText>
                  <Choices
                    label={t('own.speakerLabel', { n })}
                    options={speakers}
                    selected={line.speaker}
                    onSelect={(s) => setLine(line.key, { speaker: s === 1 ? 1 : 0 })}
                    disabled={busy}
                  />
                </View>
              )}
              <TextField
                label={t('own.lineLabel', { n })}
                hint={
                  fusha ? t('own.fushaHint', { word: fusha.instead, say: fusha.say }) : undefined
                }
                error={under((p) => p.field === 'line' && p.key === line.key)}
                value={line.text}
                onChangeText={(text) => setLine(line.key, { text })}
                maxLength={LINE_MAX_CHARS}
                multiline
                editable={!busy}
                textAlignVertical="top"
              />
              {draft.lines.length > limits.min && (
                <Button
                  variant="quiet"
                  label={t('own.removeLine', { n })}
                  onPress={() => removeLine(line.key)}
                  disabled={busy}
                />
              )}
            </View>
          </Panel>
        );
      })}
      {linesProblem && <Notice tone="danger">{linesProblem}</Notice>}
      {draft.lines.length < limits.max && (
        <Button variant="secondary" label={t('own.addLine')} onPress={addLine} disabled={busy} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
});
