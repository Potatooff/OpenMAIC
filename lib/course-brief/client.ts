import { normalizeBriefQuestions, type BriefQuestion } from './questions';

export { requirementWithAnswers } from './questions';
export type { BriefAnswer, BriefQuestion } from './questions';

/** How long the home page waits for questions before starting the course without them. */
const BRIEF_WAIT_MS = 25_000;

/**
 * The questions to ask before generating a course from `requirement`. Never
 * throws: a refusal, a timeout or no questions all give an empty list, so the
 * course always starts.
 */
export async function fetchBriefQuestions(requirement: string): Promise<BriefQuestion[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BRIEF_WAIT_MS);
  try {
    const response = await fetch('/api/course-brief', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requirement }),
      signal: controller.signal,
      credentials: 'same-origin',
    });
    if (!response.ok) return [];
    return normalizeBriefQuestions(await response.json());
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}
