import { describe, expect, it } from 'vitest';
import { fushaIn } from './dialect';

describe('fusha words in a line the user writes', () => {
  it('finds them, with or without hamza, short vowels or a «و» in front', () => {
    expect(fushaIn('ماذا تريد الان؟ وغدا نشوف').map((w) => w.say)).toEqual(['شنو', 'هسه', 'باچر']);
  });

  it('reads a phrase as one, not as its words', () => {
    expect(fushaIn('لا يوجد كهرباء').map((w) => w.say)).toEqual(['ماكو']);
  });

  it('leaves a line in Iraqi alone', () => {
    expect(fushaIn('شنو هالحچي؟ گلتلك جيب صمون، مو سمچ!')).toEqual([]);
    expect(fushaIn('هسه تجي الوطنية')).toEqual([]);
  });
});
