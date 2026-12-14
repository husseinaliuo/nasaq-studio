import { DIALECTS, TEMPLATES } from './profiles';
import { readScenario } from './schema';
import { SCENARIO_ANSWERS } from './testing';

const reading = readScenario(
  JSON.parse(JSON.stringify(SCENARIO_ANSWERS.wataniya)),
  TEMPLATES.tahshish,
);
if (reading.kind !== 'scenario') throw new Error('fixture must be valid');
export const SCENARIO_ANSWERS_SCENARIO = reading.scenario;
export { DIALECTS };
