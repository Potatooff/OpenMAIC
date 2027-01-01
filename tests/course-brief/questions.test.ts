import { describe, expect, it } from 'vitest';
import {
  normalizeBriefQuestions,
  normalizeBriefSlideTemplates,
  requirementWithAnswers,
} from '@/lib/course-brief/questions';

describe('normalizeBriefQuestions', () => {
  it('keeps up to five questions with 2 to 4 distinct options', () => {
    const questions = normalizeBriefQuestions({
      questions: [
        { question: 'Have you written any code before?', options: ['Never', 'A little', 'Yes'] },
        { question: 'One option only', options: ['Yes'] },
        {
          question: 'What is it for?',
          options: ['School', 'Work', 'School', 'Other', 'Fun', 'Data', 'Games'],
        },
        { question: 'How do you like to learn?', options: ['Examples first', 'Theory first'] },
        { question: 'A fourth question', options: ['a', 'b'] },
        { question: 'A fifth question', options: ['c', 'd'] },
        { question: 'A sixth question', options: ['e', 'f'] },
      ],
    });
    expect(questions).toEqual([
      {
        id: 'q1',
        question: 'Have you written any code before?',
        options: ['Never', 'A little', 'Yes'],
      },
      { id: 'q2', question: 'What is it for?', options: ['School', 'Work', 'Fun', 'Data'] },
      {
        id: 'q3',
        question: 'How do you like to learn?',
        options: ['Examples first', 'Theory first'],
      },
      { id: 'q4', question: 'A fourth question', options: ['a', 'b'] },
      { id: 'q5', question: 'A fifth question', options: ['c', 'd'] },
    ]);
  });

  it('gives nothing for a reply it cannot read', () => {
    expect(normalizeBriefQuestions(null)).toEqual([]);
    expect(normalizeBriefQuestions({ questions: 'none' })).toEqual([]);
    expect(normalizeBriefQuestions([{ question: 42, options: ['a', 'b'] }])).toEqual([]);
  });
});

describe('requirementWithAnswers', () => {
  it('adds the answers given after the request', () => {
    expect(
      requirementWithAnswers(
        'Teach me Python from scratch in 30 minutes',
        [
          { question: 'Have you written any code before?', answer: 'Never' },
          { question: 'What is it for?', answer: '  ' },
        ],
        'About the learner:',
      ),
    ).toBe(
      'Teach me Python from scratch in 30 minutes\n\nAbout the learner:\n- Have you written any code before? Never',
    );
  });

  it('leaves the request alone without answers', () => {
    expect(requirementWithAnswers('Teach me Python', [], 'About the learner:')).toBe(
      'Teach me Python',
    );
  });
});

describe('normalizeBriefSlideTemplates', () => {
  it('keeps the known templates and the default', () => {
    expect(
      normalizeBriefSlideTemplates({
        slideTemplates: { names: ['dark', 'neon', 'notion'], default: 'notion' },
      }),
    ).toEqual({ names: ['dark', 'notion'], default: 'notion' });
  });

  it('offers nothing when the server offers nothing', () => {
    expect(normalizeBriefSlideTemplates({ questions: [], slideTemplates: null })).toBeNull();
    expect(normalizeBriefSlideTemplates({})).toBeNull();
  });
});
