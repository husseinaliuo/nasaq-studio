import mawlida from '../test-fixtures/mawlida.json';
import wataniya from '../test-fixtures/wataniya.json';

/**
 * Test data only, never used by the app: a complete answer in the shape the text model must
 * return, for idea 1 (waiting for the national grid in summer). Written by hand to the rules.
 */
export const SCENARIO_ANSWERS = { wataniya } as const;

/** The same for the talking template: one person talking to the camera. */
export const TALKING_ANSWERS = { mawlida } as const;
