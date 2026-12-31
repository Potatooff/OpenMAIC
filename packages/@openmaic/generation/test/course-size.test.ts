import { describe, expect, it } from 'vitest';
import {
  buildOutlinePrompt,
  COURSE_SIZE_PRESETS,
  COURSE_SIZE_SHAPES,
  formatCourseSizeForPrompt,
  parseCourseSize,
  planCourseSize,
  presetForMaterial,
} from '@openmaic/generation';

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');

describe('course size', () => {
  it('reads a preset or custom numbers, and refuses anything else', () => {
    expect(parseCourseSize({ preset: 'deep' })).toEqual({ ok: true, value: { preset: 'deep' } });
    expect(parseCourseSize({ preset: 'custom', slides: 9, practiceEvery: 3 })).toEqual({
      ok: true,
      value: { preset: 'custom', slides: 9, practiceEvery: 3 },
    });
    expect(parseCourseSize({ preset: 'custom', slides: 9, practiceEvery: 0 }).ok).toBe(true);
    expect(parseCourseSize({ preset: 'custom', slides: 1, practiceEvery: 3 }).ok).toBe(false);
    expect(parseCourseSize({ preset: 'custom', slides: 9, practiceEvery: 1 }).ok).toBe(false);
    expect(parseCourseSize({ preset: 'custom', slides: 9.5, practiceEvery: 3 }).ok).toBe(false);
    expect(parseCourseSize({ preset: 'huge' })).toEqual({
      ok: false,
      message: 'courseSize.preset must be one of quick, short, standard, deep, full, custom',
    });
    expect(parseCourseSize('deep').ok).toBe(false);
  });

  it('keeps the presets apart and growing', () => {
    for (let i = 1; i < COURSE_SIZE_PRESETS.length; i += 1) {
      const before = COURSE_SIZE_SHAPES[COURSE_SIZE_PRESETS[i - 1]!];
      const after = COURSE_SIZE_SHAPES[COURSE_SIZE_PRESETS[i]!];
      expect(after.slides[0]).toBeGreaterThan(before.slides[1]);
      expect(after.practice[0]).toBeGreaterThanOrEqual(before.practice[1]);
    }
  });

  it('sizes a course from its material when nothing is picked', () => {
    expect(presetForMaterial(undefined)).toBeNull();
    expect(presetForMaterial(words(100))).toBeNull();
    expect(presetForMaterial(words(500))).toBe('quick');
    expect(presetForMaterial(words(2_000))).toBe('short');
    expect(presetForMaterial(words(4_000))).toBe('standard');
    expect(presetForMaterial(words(10_000))).toBe('deep');
    expect(presetForMaterial(words(20_000))).toBe('full');
    expect(planCourseSize(undefined, words(4_000))).toMatchObject({
      source: 'material',
      preset: 'standard',
    });
    // The learner's pick wins over the material.
    expect(planCourseSize({ preset: 'quick' }, words(20_000))).toMatchObject({
      source: 'chosen',
      preset: 'quick',
    });
    expect(planCourseSize(undefined)).toBeNull();
  });

  it('counts the quizzes of a custom course', () => {
    expect(planCourseSize({ preset: 'custom', slides: 12, practiceEvery: 3 })).toMatchObject({
      slides: [12, 12],
      practice: [4, 4],
    });
    expect(planCourseSize({ preset: 'custom', slides: 12, practiceEvery: 0 })).toMatchObject({
      practice: [1, 1],
    });
  });

  it('puts the size in the user prompt and keeps the system prompt the same', () => {
    const asked = buildOutlinePrompt(
      { requirement: 'Teach me Python from scratch in 30 minutes' },
      { courseSize: planCourseSize({ preset: 'short' }) },
    );
    const free = buildOutlinePrompt({ requirement: 'Teach me Python from scratch in 30 minutes' });
    expect(asked.system).toBe(free.system);
    expect(asked.system).not.toMatch(/scenes per minute/);
    expect(asked.user).toContain('Plan 5 to 7 teaching scenes');
    expect(asked.user).toContain('2 practice scenes');
    expect(free.user).toContain('No size was chosen');
    expect(formatCourseSizeForPrompt(null)).toContain('never plan more than 24');
  });
});
