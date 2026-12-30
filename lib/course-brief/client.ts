import {
  normalizeBriefQuestions,
  normalizeBriefSlideTemplates,
  type BriefQuestion,
  type BriefSlideTemplates,
} from './questions';

export { requirementWithAnswers } from './questions';
export type {
  BriefAnswer,
  BriefQuestion,
  BriefSlideTemplate,
  BriefSlideTemplates,
} from './questions';

export interface Brief {
  questions: BriefQuestion[];
  /** Offered when slides are made from templates; null otherwise. */
  slideTemplates: BriefSlideTemplates | null;
}

/** How long the home page waits for questions before starting the course without them. */
const BRIEF_WAIT_MS = 25_000;

/**
 * What to ask before generating a course from `requirement`. Never throws: a
 * refusal or a timeout gives nothing to ask, so the course always starts.
 */
export async function fetchBrief(requirement: string): Promise<Brief> {
  const none: Brief = { questions: [], slideTemplates: null };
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
    if (!response.ok) return none;
    const body: unknown = await response.json();
    return {
      questions: normalizeBriefQuestions(body),
      slideTemplates: normalizeBriefSlideTemplates(body),
    };
  } catch {
    return none;
  } finally {
    clearTimeout(timer);
  }
}
