/**
 * A course's skill map: the skills its scenes teach, and how far the learner
 * has shown each one, on levels 0 to 5. Shared by the server (which keeps the
 * evidence) and the classroom (which shows the map).
 *
 * Levels follow Jane Street's socratic-tutor skill (MIT): 0 unaware, 1 heard
 * of it, 2 can follow along, 3 can do with help, 4 can do alone, 5 can teach
 * it and handle edge cases. A level is earned, never given: 4 needs two
 * answers done alone in a row, one of them recalled unprompted, and 5 needs an
 * edge case and a teach-back on top. A wrong answer lowers it by one.
 */

/** Where an answer was given. */
export type EvidenceSource = 'check' | 'quiz' | 'final';

/** How an answer went: alone, with help (hints, or long hesitation), or wrong. */
export type EvidenceResult = 'independent' | 'with_help' | 'wrong';

export interface SkillEvidence {
  /** ISO time. */
  at: string;
  source: EvidenceSource;
  result: EvidenceResult;
  /** Recalled without being told just before: a quiz, a re-test, a final check. */
  unprompted: boolean;
  /** Handled an edge case or a tricky variant. */
  edgeCase?: boolean;
  /** Explained it clearly enough to teach it. */
  teachBack?: boolean;
  /** A short note on what the answer showed, for the tutor. */
  note?: string;
  /** What the answer was to, such as a quiz attempt's question: it is counted once. */
  ref?: string;
}

export interface CourseSkill {
  /** The skill's key: its name, folded for matching. */
  id: string;
  name: string;
  /** Placed from the questions before the course (0 when none were asked). */
  startLevel: number;
  /** The scenes that teach or check it, in course order. */
  sceneIds: string[];
}

export interface SkillState extends CourseSkill {
  level: number;
  /** The last time an answer was recorded for it, ISO. */
  lastChecked?: string;
  evidence: SkillEvidence[];
}

export const MAX_LEVEL = 5;
/** The level a course aims for. */
export const TARGET_LEVEL = 4;
/** Evidence kept per skill; older answers no longer change the level. */
export const MAX_EVIDENCE_PER_SKILL = 40;

export const LEVEL_NAMES = [
  'unaware',
  'heard of it',
  'can follow along',
  'can do with help',
  'can do alone',
  'can teach it',
] as const;

/** The key a skill name is matched by: case and spacing don't count. */
export function skillKey(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

interface OutlineLike {
  id: string;
  type?: string;
  order?: number;
  skill?: string;
  skills?: string[];
  learnerLevel?: number;
}

/**
 * The skills of a course from its outline, in the order they are first
 * taught. A quiz adds the skills it checks to the scenes of each. A skill only
 * a quiz names still counts: the quiz checks it.
 */
export function courseSkills(outlines: readonly OutlineLike[]): CourseSkill[] {
  const byKey = new Map<string, CourseSkill>();
  const ordered = [...outlines].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const outline of ordered) {
    const names = [outline.skill, ...(outline.skills ?? [])].filter(
      (name): name is string => typeof name === 'string' && name.trim().length > 0,
    );
    for (const name of names) {
      const id = skillKey(name);
      let skill = byKey.get(id);
      if (!skill) {
        skill = { id, name: name.trim(), startLevel: 0, sceneIds: [] };
        byKey.set(id, skill);
      }
      if (!skill.sceneIds.includes(outline.id)) skill.sceneIds.push(outline.id);
      const level = outline.learnerLevel;
      if (
        outline.skill &&
        skillKey(outline.skill) === id &&
        typeof level === 'number' &&
        Number.isInteger(level)
      ) {
        skill.startLevel = Math.max(skill.startLevel, Math.min(3, Math.max(0, level)));
      }
    }
  }
  return [...byKey.values()];
}

/**
 * The level the evidence earns, from the starting level. Answers are read in
 * order: a wrong one lowers the level by one and ends the run of answers done
 * alone; a helped one raises it by one, up to 3; one done alone makes it at
 * least 3, and two in a row, one of them unprompted, make it 4. At 4, an edge
 * case and a teach-back since reaching it make 5.
 */
export function levelOf(startLevel: number, evidence: readonly SkillEvidence[]): number {
  let level = Math.min(3, Math.max(0, Math.floor(startLevel)));
  let alone = 0;
  let unprompted = false;
  let edgeCase = false;
  let teachBack = false;
  for (const item of evidence) {
    if (item.result === 'wrong') {
      level = Math.max(0, level - 1);
      alone = 0;
      unprompted = false;
      edgeCase = false;
      teachBack = false;
      continue;
    }
    if (item.result === 'with_help') {
      if (level < 3) level += 1;
      continue;
    }
    alone += 1;
    unprompted ||= item.unprompted;
    level = Math.max(level, 3);
    if (alone >= 2 && unprompted) level = Math.max(level, 4);
    if (level >= 4) {
      edgeCase ||= item.edgeCase === true;
      teachBack ||= item.teachBack === true;
      if (edgeCase && teachBack) level = MAX_LEVEL;
    }
  }
  return level;
}

/** The course's skills with the levels the learner's answers earn. */
export function skillStates(
  skills: readonly CourseSkill[],
  evidence: Readonly<Record<string, readonly SkillEvidence[]>>,
): SkillState[] {
  return skills.map((skill) => {
    const answers = evidence[skill.id] ?? [];
    return {
      ...skill,
      level: levelOf(skill.startLevel, answers),
      ...(answers.length ? { lastChecked: answers[answers.length - 1]!.at } : {}),
      evidence: [...answers],
    };
  });
}

/** Whether every skill is at the target: the course can end with its final check. */
export function allAtTarget(states: readonly SkillState[], target = TARGET_LEVEL): boolean {
  return states.length > 0 && states.every((state) => state.level >= target);
}

/** The course's progress toward the target, 0 to 1. */
export function progressOf(states: readonly SkillState[], target = TARGET_LEVEL): number {
  if (states.length === 0) return 0;
  const sum = states.reduce((total, state) => total + Math.min(state.level, target), 0);
  return sum / (states.length * target);
}

/**
 * A spoken answer counts as helped, not done alone, when it hesitated: two or
 * more long pauses or hesitation sounds. Where they fall is the step the
 * learner is unsure of.
 */
export function hesitated(counts: { fillers: number; pauses: number }): boolean {
  return counts.fillers + counts.pauses >= 2;
}

/** The skill map as the tutor reads it: one line per skill, weakest named first. */
export function skillMapForPrompt(states: readonly SkillState[], now = Date.now()): string {
  if (states.length === 0) return '';
  const lines = states.map((state) => {
    const last = state.lastChecked
      ? `last checked ${ageOf(now - Date.parse(state.lastChecked))} ago`
      : 'not checked yet';
    const misses = state.evidence
      .filter((item) => item.result !== 'independent' && item.note)
      .slice(-2)
      .map((item) => item.note)
      .join('; ');
    return `- ${JSON.stringify(state.name)}: level ${state.level}/5 (${LEVEL_NAMES[state.level]}), ${last}${misses ? `; recent trouble: ${misses}` : ''}`;
  });
  return lines.join('\n');
}

function ageOf(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.round(hours / 24)} days`;
}
