/**
 * How big a course is: the learner picks a size before generating, or the
 * course is sized from the uploaded material, or the outline model decides
 * from the request. The size is turned into a short block in the outline's
 * user prompt (the system prompt stays byte-stable, so a server's prompt
 * cache keeps working).
 *
 * Sizes are described by what the learner gets (how many ideas, how much
 * practice), not by minutes: how long a scene takes depends on the voice, the
 * learner and the pauses, so minutes were a poor way to count scenes.
 */

export const COURSE_SIZE_PRESETS = ['quick', 'short', 'standard', 'deep', 'full'] as const;
export type CourseSizePreset = (typeof COURSE_SIZE_PRESETS)[number];

/** A preset, or the learner's own numbers. Absent means "let the course decide". */
export type CourseSize =
  | { preset: CourseSizePreset }
  | {
      preset: 'custom';
      /** Teaching scenes (slides and interactive pages), 2 to 40. */
      slides: number;
      /** A practice scene after every this many teaching scenes (2 to 8); 0 = one at the end only. */
      practiceEvery: number;
    };

export interface CourseSizePlan {
  /** Where the size came from. */
  source: 'chosen' | 'material';
  preset: CourseSizePreset | 'custom';
  /** Teaching scenes, inclusive range. */
  slides: [number, number];
  /** Practice scenes (quizzes), inclusive range. */
  practice: [number, number];
  /** What the learner gets, in the words the prompt uses. */
  meaning: string;
}

interface PresetShape {
  slides: [number, number];
  practice: [number, number];
  meaning: string;
}

/**
 * What each preset covers. The ranges stay apart from each other so that two
 * neighbouring presets give visibly different courses.
 */
export const COURSE_SIZE_SHAPES: Record<CourseSizePreset, PresetShape> = {
  quick: {
    slides: [3, 4],
    practice: [1, 1],
    meaning: 'the main idea with one worked example, and one short check at the end',
  },
  short: {
    slides: [5, 7],
    practice: [2, 2],
    meaning: 'the basics, each with an example, and a check after the first half and at the end',
  },
  standard: {
    slides: [8, 11],
    practice: [3, 4],
    meaning: 'the basics and how they work together, with practice every few slides',
  },
  deep: {
    slides: [12, 16],
    practice: [4, 6],
    meaning:
      'the basics plus more examples, common mistakes and a few harder cases, with regular practice',
  },
  full: {
    slides: [17, 24],
    practice: [6, 8],
    meaning:
      'everything a beginner course on the topic would cover, step by step, with lots of practice',
  },
};

export const CUSTOM_SLIDES_RANGE = [2, 40] as const;
export const CUSTOM_PRACTICE_EVERY_RANGE = [2, 8] as const;

export function isCourseSizePreset(value: unknown): value is CourseSizePreset {
  return typeof value === 'string' && (COURSE_SIZE_PRESETS as readonly string[]).includes(value);
}

const isWhole = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

/** A course size from untrusted input, or an error message. */
export function parseCourseSize(
  value: unknown,
): { ok: true; value: CourseSize } | { ok: false; message: string } {
  const record = (value ?? null) as Record<string, unknown> | null;
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { ok: false, message: 'courseSize must be an object' };
  }
  if (isCourseSizePreset(record.preset)) {
    return { ok: true, value: { preset: record.preset } };
  }
  if (record.preset === 'custom') {
    const [minSlides, maxSlides] = CUSTOM_SLIDES_RANGE;
    if (!isWhole(record.slides, minSlides, maxSlides)) {
      return {
        ok: false,
        message: `courseSize.slides must be a whole number from ${minSlides} to ${maxSlides}`,
      };
    }
    const [minEvery, maxEvery] = CUSTOM_PRACTICE_EVERY_RANGE;
    if (record.practiceEvery !== 0 && !isWhole(record.practiceEvery, minEvery, maxEvery)) {
      return {
        ok: false,
        message: `courseSize.practiceEvery must be 0 or a whole number from ${minEvery} to ${maxEvery}`,
      };
    }
    return {
      ok: true,
      value: {
        preset: 'custom',
        slides: record.slides,
        practiceEvery: record.practiceEvery as number,
      },
    };
  }
  return {
    ok: false,
    message: `courseSize.preset must be one of ${[...COURSE_SIZE_PRESETS, 'custom'].join(', ')}`,
  };
}

/** Practice scenes for a custom course: one per `every` teaching scenes, at least one. */
export function customPracticeCount(slides: number, every: number): number {
  return every === 0 ? 1 : Math.max(1, Math.floor(slides / every));
}

/**
 * The preset an uploaded material calls for, by its length in words: a
 * handout gets a short course, a chapter a standard one, a long document a
 * deep or full one. Null when there is no material text to go by.
 */
export function presetForMaterial(text: string | undefined): CourseSizePreset | null {
  const words = text?.trim() ? text.trim().split(/\s+/u).length : 0;
  if (words < 150) return null;
  if (words < 800) return 'quick';
  if (words < 2_500) return 'short';
  if (words < 6_000) return 'standard';
  if (words < 15_000) return 'deep';
  return 'full';
}

/**
 * The size the outline is written to: the learner's pick, else one from the
 * material, else none (the outline model decides from the request).
 */
export function planCourseSize(
  size: CourseSize | undefined,
  materialText?: string,
): CourseSizePlan | null {
  if (size?.preset === 'custom') {
    const practice = customPracticeCount(size.slides, size.practiceEvery);
    return {
      source: 'chosen',
      preset: 'custom',
      slides: [size.slides, size.slides],
      practice: [practice, practice],
      meaning:
        size.practiceEvery === 0
          ? `${size.slides} teaching scenes and one check at the end`
          : `${size.slides} teaching scenes with a short check after about every ${size.practiceEvery}`,
    };
  }
  const preset = size?.preset ?? presetForMaterial(materialText);
  if (!preset) return null;
  const shape = COURSE_SIZE_SHAPES[preset];
  return {
    source: size ? 'chosen' : 'material',
    preset,
    slides: [...shape.slides],
    practice: [...shape.practice],
    meaning: shape.meaning,
  };
}

const range = ([min, max]: [number, number]) => (min === max ? `${min}` : `${min} to ${max}`);

/** The outline prompt's block on how big the course is. */
export function formatCourseSizeForPrompt(plan: CourseSizePlan | null): string {
  if (!plan) {
    return [
      '## Course Size',
      '',
      'No size was chosen. Size the course to the request: one teaching scene per new idea, plus a short quiz after every two or three teaching scenes and one at the end. Most requests need 6 to 12 teaching scenes; never plan more than 24. If the request names a length in minutes, count about one scene per 2 to 3 minutes.',
    ].join('\n');
  }
  const why =
    plan.source === 'material'
      ? 'The course is sized from the uploaded material'
      : plan.preset === 'custom'
        ? 'The learner set the size of the course'
        : `The learner chose a ${plan.preset} course`;
  return [
    '## Course Size',
    '',
    `${why}: ${plan.meaning}.`,
    '',
    `- Plan ${range(plan.slides)} teaching scenes (\`slide\` or \`interactive\`) and ${range(plan.practice)} practice scenes (\`quiz\`), spread through the course, the last one at the end.`,
    '- This size sets the number of scenes. A length in minutes in the request does not change it.',
    "- If the topic doesn't fit, keep the ideas a beginner needs first and leave the rest out; don't squeeze several new ideas onto one slide to make room.",
  ].join('\n');
}

/** Teaching and practice scenes in an outline, to compare with its plan. */
export function countOutlineScenes(outlines: ReadonlyArray<{ type?: string }>): {
  teaching: number;
  practice: number;
} {
  let teaching = 0;
  let practice = 0;
  for (const outline of outlines) {
    if (outline.type === 'quiz') practice += 1;
    else teaching += 1;
  }
  return { teaching, practice };
}
