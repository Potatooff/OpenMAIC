import { describe, expect, it } from 'vitest';

import {
  allAtTarget,
  courseSkills,
  hesitated,
  levelOf,
  progressOf,
  skillKey,
  skillMapForPrompt,
  skillStates,
  type SkillEvidence,
} from '@/lib/tutor/skill-map';

const at = '2027-01-01T00:00:00.000Z';
const answer = (
  result: SkillEvidence['result'],
  extra: Partial<SkillEvidence> = {},
): SkillEvidence => ({ at, source: 'check', result, unprompted: false, ...extra });

describe('courseSkills', () => {
  it('lists the skills in teaching order, once each, with the quiz scenes that check them', () => {
    const skills = courseSkills([
      { id: 'q', order: 3, type: 'quiz', skills: ['Limits  from a graph', 'One-sided limits'] },
      { id: 'a', order: 1, type: 'slide', skill: 'Limits from a graph', learnerLevel: 2 },
      { id: 'b', order: 2, type: 'slide', skill: 'One-sided limits' },
      { id: 'c', order: 4, type: 'slide' },
    ]);
    expect(skills).toEqual([
      {
        id: 'limits from a graph',
        name: 'Limits from a graph',
        startLevel: 2,
        sceneIds: ['a', 'q'],
      },
      { id: 'one-sided limits', name: 'One-sided limits', startLevel: 0, sceneIds: ['b', 'q'] },
    ]);
  });

  it('caps a starting level at 3 and ignores one a quiz states', () => {
    const [skill] = courseSkills([
      { id: 'a', order: 1, skill: 'Slope', learnerLevel: 7 },
      { id: 'q', order: 2, skills: ['Slope'], learnerLevel: 3 },
    ]);
    expect(skill!.startLevel).toBe(3);
  });

  it('matches names regardless of case and spacing', () => {
    expect(skillKey('  Chain   RULE ')).toBe('chain rule');
  });
});

describe('levelOf', () => {
  it('starts from the placement and never above 3', () => {
    expect(levelOf(2, [])).toBe(2);
    expect(levelOf(9, [])).toBe(3);
  });

  it('raises a helped answer by one, up to 3', () => {
    expect(levelOf(0, [answer('with_help')])).toBe(1);
    expect(levelOf(3, [answer('with_help'), answer('with_help')])).toBe(3);
  });

  it('needs two answers done alone in a row, one unprompted, for 4', () => {
    expect(levelOf(0, [answer('independent')])).toBe(3);
    expect(levelOf(0, [answer('independent'), answer('independent')])).toBe(3);
    expect(levelOf(0, [answer('independent'), answer('independent', { unprompted: true })])).toBe(
      4,
    );
  });

  it('lowers a level by one for a wrong answer and restarts the run', () => {
    const four = [answer('independent', { unprompted: true }), answer('independent')];
    expect(levelOf(0, four)).toBe(4);
    expect(levelOf(0, [...four, answer('wrong')])).toBe(3);
    expect(levelOf(0, [...four, answer('wrong'), answer('independent')])).toBe(3);
    expect(levelOf(0, [answer('wrong')])).toBe(0);
  });

  it('needs an edge case and a teach-back after reaching 4 for 5', () => {
    const four = [answer('independent', { unprompted: true }), answer('independent')];
    expect(levelOf(0, [...four, answer('independent', { edgeCase: true })])).toBe(4);
    expect(
      levelOf(0, [
        ...four,
        answer('independent', { edgeCase: true }),
        answer('independent', { teachBack: true }),
      ]),
    ).toBe(5);
    // Before 4, an edge case counts for nothing toward 5.
    expect(levelOf(0, [answer('independent', { edgeCase: true, teachBack: true })])).toBe(3);
  });
});

describe('skill states', () => {
  const skills = courseSkills([
    { id: 'a', order: 1, skill: 'Slope', learnerLevel: 1 },
    { id: 'b', order: 2, skill: 'Intercept', learnerLevel: 3 },
  ]);
  const evidence = {
    slope: [answer('wrong', { note: 'mixed up rise and run' })],
    intercept: [answer('independent', { unprompted: true }), answer('independent')],
  };

  it('works out levels and the last check', () => {
    const states = skillStates(skills, evidence);
    expect(states.map((state) => [state.name, state.level, state.lastChecked])).toEqual([
      ['Slope', 0, at],
      ['Intercept', 4, at],
    ]);
    expect(allAtTarget(states)).toBe(false);
    expect(progressOf(states)).toBe(0.5);
  });

  it('tells the tutor the levels and recent trouble, one line per skill', () => {
    const text = skillMapForPrompt(skillStates(skills, evidence), Date.parse(at) + 3 * 60_000);
    expect(text).toContain(
      '- "Slope": level 0/5 (unaware), last checked 3 min ago; recent trouble: mixed up rise and run',
    );
    expect(text).toContain('- "Intercept": level 4/5 (can do alone)');
  });
});

describe('hesitated', () => {
  it('counts two or more pauses or fillers as hesitation', () => {
    expect(hesitated({ fillers: 1, pauses: 0 })).toBe(false);
    expect(hesitated({ fillers: 1, pauses: 1 })).toBe(true);
  });
});
