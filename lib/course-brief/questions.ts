/**
 * The few questions asked before a course is generated, and how the answers
 * join the learner's request. Shared by the server (which checks what the
 * model wrote) and the home page (which shows the questions).
 */

export interface BriefQuestion {
  id: string;
  question: string;
  options: string[];
}

export interface BriefAnswer {
  question: string;
  answer: string;
}

/** The slide templates a course can be drawn in, as the brief offers them. */
export const BRIEF_SLIDE_TEMPLATES = ['dark', 'light', 'notion', 'warm'] as const;
export type BriefSlideTemplate = (typeof BRIEF_SLIDE_TEMPLATES)[number];

export interface BriefSlideTemplates {
  names: BriefSlideTemplate[];
  /** The server's template, used when the learner skips. */
  default: BriefSlideTemplate;
}

const isTemplate = (value: unknown): value is BriefSlideTemplate =>
  typeof value === 'string' && (BRIEF_SLIDE_TEMPLATES as readonly string[]).includes(value);

/** The templates the server offers, or null when slides aren't made from layouts. */
export function normalizeBriefSlideTemplates(value: unknown): BriefSlideTemplates | null {
  const record = (value ?? {}) as { slideTemplates?: { names?: unknown; default?: unknown } };
  const offered = record.slideTemplates;
  if (!offered || !Array.isArray(offered.names)) return null;
  const names = offered.names.filter(isTemplate);
  if (names.length < 2) return null;
  return { names, default: isTemplate(offered.default) ? offered.default : names[0] };
}

export const MAX_BRIEF_QUESTIONS = 3;
const MAX_OPTIONS = 4;
const MAX_QUESTION_CHARS = 160;
const MAX_OPTION_CHARS = 60;

const clean = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text && text.length <= max ? text : null;
};

/** Keeps only well-formed questions: a sentence and 2 to 4 distinct short options. */
export function normalizeBriefQuestions(value: unknown): BriefQuestion[] {
  const list = Array.isArray(value)
    ? value
    : value && typeof value === 'object'
      ? (value as { questions?: unknown }).questions
      : undefined;
  if (!Array.isArray(list)) return [];
  const out: BriefQuestion[] = [];
  for (const item of list) {
    if (out.length >= MAX_BRIEF_QUESTIONS) break;
    const record = (item ?? {}) as { question?: unknown; options?: unknown };
    const question = clean(record.question, MAX_QUESTION_CHARS);
    if (!question || !Array.isArray(record.options)) continue;
    const options = [
      ...new Set(
        record.options
          .map((o) => clean(o, MAX_OPTION_CHARS))
          .filter((o): o is string => !!o && !/^(?:other|autre|otro|其他|その他)\b/i.test(o)),
      ),
    ].slice(0, MAX_OPTIONS);
    if (options.length < 2) continue;
    out.push({ id: `q${out.length + 1}`, question, options });
  }
  return out;
}

/** The request with the learner's answers after it, as the course planner reads them. */
export function requirementWithAnswers(
  requirement: string,
  answers: readonly BriefAnswer[],
  heading: string,
): string {
  const given = answers
    .map((a) => ({ question: a.question.trim(), answer: a.answer.trim() }))
    .filter((a) => a.question && a.answer);
  if (!given.length) return requirement;
  const lines = given.map((a) => `- ${a.question} ${a.answer}`);
  return `${requirement.trimEnd()}\n\n${heading}\n${lines.join('\n')}`;
}
