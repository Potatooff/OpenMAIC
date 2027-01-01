import type { QuizQuestion } from '@openmaic/dsl';
import { describe, expect, it } from 'vitest';

import { quizEvidence } from '@/lib/server/tutor/quiz-evidence';

const questions: QuizQuestion[] = [
  { id: 'q1', type: 'single', question: 'A?', skill: 'Slope' },
  { id: 'q2', type: 'short_answer', question: 'Why?', answerFormat: 'spoken', skill: 'Slope' },
  { id: 'q3', type: 'single', question: 'C?' },
  { id: 'q4', type: 'single', question: 'D?', skill: 'Intercept' },
];

describe('quizEvidence', () => {
  it('turns graded questions that name a skill into answers to it', () => {
    const at = new Date('2027-01-01T00:00:00.000Z');
    const evidence = quizEvidence(
      'attempt-1',
      'scene-quiz',
      questions,
      { q1: ['A'], q2: 'um it goes [pause 2.1s] up', q3: ['B'], q4: ['C'] },
      [
        { questionId: 'q1', status: 'correct' },
        { questionId: 'q2', status: 'correct' },
        { questionId: 'q3', status: 'correct' },
        { questionId: 'q4', status: 'incorrect' },
      ],
      at,
    );
    expect(evidence).toEqual([
      {
        skill: 'Slope',
        sceneId: 'scene-quiz',
        evidence: {
          at: at.toISOString(),
          source: 'quiz',
          result: 'independent',
          unprompted: true,
          ref: 'attempt-1:q1',
        },
      },
      {
        skill: 'Slope',
        sceneId: 'scene-quiz',
        evidence: {
          at: at.toISOString(),
          source: 'quiz',
          result: 'with_help',
          unprompted: true,
          note: 'right, but hesitated when saying it',
          ref: 'attempt-1:q2',
        },
      },
      {
        skill: 'Intercept',
        sceneId: 'scene-quiz',
        evidence: {
          at: at.toISOString(),
          source: 'quiz',
          result: 'wrong',
          unprompted: true,
          ref: 'attempt-1:q4',
        },
      },
    ]);
  });

  it('skips ungraded questions', () => {
    expect(
      quizEvidence('a', 's', questions, { q1: ['A'] }, [{ questionId: 'q1', status: 'ungraded' }]),
    ).toEqual([]);
  });
});
