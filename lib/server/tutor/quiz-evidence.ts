/**
 * What a graded quiz shows about the course's skills: each question that names
 * a skill gives one answer to it. Right counts as done alone, unless it was
 * spoken with hesitation, which counts as helped; wrong lowers the level. A
 * quiz comes after the teaching, so its answers count as recalled unprompted.
 */
import type { QuizQuestion } from '@openmaic/dsl';

import { answerFormatOf, spokenCounts } from '@/lib/quiz/answer-format';
import { hesitated } from '@/lib/tutor/skill-map';

import type { NewEvidence } from './skill-evidence';

interface GradedResult {
  questionId: string;
  status: 'correct' | 'incorrect' | 'ungraded';
}

export function quizEvidence(
  attemptId: string,
  sceneId: string,
  questions: readonly QuizQuestion[],
  answers: Readonly<Record<string, string | string[]>>,
  results: readonly GradedResult[],
  at = new Date(),
): NewEvidence[] {
  const byId = new Map(questions.map((question) => [question.id, question]));
  const out: NewEvidence[] = [];
  for (const result of results) {
    if (result.status === 'ungraded') continue;
    const question = byId.get(result.questionId);
    const skill = typeof question?.skill === 'string' ? question.skill.trim() : '';
    if (!question || !skill) continue;
    const answer = [answers[question.id] ?? ''].flat().join('\n');
    const spokenWithHesitation =
      answerFormatOf(question) === 'spoken' && hesitated(spokenCounts(answer));
    out.push({
      skill,
      sceneId,
      evidence: {
        at: at.toISOString(),
        source: 'quiz',
        result:
          result.status === 'incorrect'
            ? 'wrong'
            : spokenWithHesitation
              ? 'with_help'
              : 'independent',
        unprompted: true,
        ...(spokenWithHesitation ? { note: 'right, but hesitated when saying it' } : {}),
        ref: `${attemptId}:${question.id}`,
      },
    });
  }
  return out;
}
