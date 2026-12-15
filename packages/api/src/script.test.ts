import { describe, expect, it } from 'vitest';
import { parseScript } from './script';

const PLACE = { placeWords: ['المكان'] };

describe('the scenario typed in one box', () => {
  it('reads each row as a name, a colon and a line, people in the order they speak', () => {
    const s = parseScript(
      'المكان: مطبخ ببغداد بالصيف\nأبو علي: وين الكهرباء؟\nأم علي: راحت ويا الوطنية.\nأبو علي: يعني نموت من الحر؟',
      PLACE,
    );
    expect(s.place).toBe('مطبخ ببغداد بالصيف');
    expect(s.names).toEqual(['أبو علي', 'أم علي']);
    expect(s.lines).toEqual([
      { row: 2, speaker: 0, line: 'وين الكهرباء؟' },
      { row: 3, speaker: 1, line: 'راحت ويا الوطنية.' },
      { row: 4, speaker: 0, line: 'يعني نموت من الحر؟' },
    ]);
    expect(s.problems).toEqual([]);
  });

  it('carries a row with no name on to the line above, and skips blank rows and dashes', () => {
    const s = parseScript('- حجي: والله العظيم\n\nما شفت هيچ صيف\n• حجي：مو طبيعي', PLACE);
    expect(s.place).toBe('');
    expect(s.names).toEqual(['حجي']);
    expect(s.lines.map((l) => l.line)).toEqual(['والله العظيم ما شفت هيچ صيف', 'مو طبيعي']);
  });

  it('keeps a colon inside a sentence as part of the line', () => {
    const s = parseScript('أمي: گالتلي اليوم الصبح: لا تطلع');
    expect(s.lines).toEqual([{ row: 1, speaker: 0, line: 'گالتلي اليوم الصبح: لا تطلع' }]);
    const long = parseScript('أبو علي: هلو\nگلتله بصراحة وبكل هدوء: لا');
    expect(long.lines[0]!.line).toBe('هلو گلتله بصراحة وبكل هدوء: لا');
  });

  it('takes as many people as the customer writes, up to one per line a video holds', () => {
    const s = parseScript('أبو علي: هلو\nأم علي: هلا\nعلي: شكو\nزينب: ماكو\nأبو علي: يلا');
    expect(s.problems).toEqual([]);
    expect(s.names).toEqual(['أبو علي', 'أم علي', 'علي', 'زينب']);
    expect(s.lines.map((l) => l.speaker)).toEqual([0, 1, 2, 3, 0]);
  });

  it('says which row is wrong', () => {
    expect(parseScript('').problems).toEqual([{ code: 'SCRIPT_EMPTY' }]);
    expect(parseScript('شلونكم').problems).toEqual([{ code: 'NO_SPEAKER', row: 1 }]);
    expect(parseScript('أ: هلو\nب: هلا\nج: شكو\nد: ماكو\nه: يلا\nو: باي').problems).toEqual([
      { code: 'TOO_MANY_PEOPLE', row: 6, max: 5 },
    ]);
    expect(parseScript('أ: هلو\nب:').problems).toEqual([{ code: 'EMPTY_LINE', row: 2 }]);
    // A name whose line is on the row below is fine.
    expect(parseScript('أ:\nهلو').lines).toEqual([{ row: 1, speaker: 0, line: 'هلو' }]);
  });
});
