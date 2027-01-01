import { describe, expect, it, vi } from 'vitest';

import { buildRecordCheckTool } from '@/lib/chat/pi/tools/record-check';
import { pickTutor, skillMapPrompt, tutorInstruction } from '@/lib/chat/pi/tutor-turn';
import type { AgentConfig } from '@/lib/orchestration/registry/types';
import { FINAL_CHECK_PROMPT } from '@/lib/tutor/final-check';
import { skillStates, courseSkills } from '@/lib/tutor/skill-map';
import type { StatelessChatRequest } from '@/lib/types/chat';

const agent = (id: string, role: string) => ({ id, name: id, role }) as unknown as AgentConfig;

function body(
  config: Partial<StatelessChatRequest['config']> = {},
  messages: StatelessChatRequest['messages'] = [],
): StatelessChatRequest {
  return {
    messages,
    storeState: {
      stage: null,
      scenes: [],
      currentSceneId: null,
      mode: 'playback',
      whiteboardOpen: false,
    },
    config: { agentIds: ['default-1'], ...config },
  } as StatelessChatRequest;
}

const question = [
  { id: 'u1', role: 'user' as const, parts: [{ type: 'text' as const, text: 'Is it 4?' }] },
];

describe('the tutor turn', () => {
  it('picks the teacher, else an assistant, else the first agent', () => {
    expect(pickTutor([agent('s', 'student'), agent('t', 'teacher')])?.id).toBe('t');
    expect(pickTutor([agent('s', 'student'), agent('a', 'assistant')])?.id).toBe('a');
    expect(pickTutor([agent('s', 'student')])?.id).toBe('s');
  });

  it('answers the learner in a Q&A turn', () => {
    const text = tutorInstruction(body({ sessionType: 'qa' }, question), undefined, false);
    expect(text).toContain("Reply to the learner's latest message, as their tutor.");
    expect(text).toContain('"Is it 4?"');
  });

  it('opens a slide check with one question, keeping the author note private', () => {
    const text = tutorInstruction(
      body({
        sessionType: 'discussion',
        discussionTopic: 'What happens to the limit if the hole moves?',
        discussionPrompt: 'Right: nothing; the usual mistake is to plug in.',
      }),
      undefined,
      false,
    );
    expect(text).toContain('The lesson paused for a check on: What happens to the limit');
    expect(text).toContain("Author's note for the check (for you only)");
    expect(text).toContain('one question');
  });

  it('runs the final check one skill at a time, opening and going on', () => {
    const config = {
      sessionType: 'discussion' as const,
      discussionTopic: 'Final check',
      discussionPrompt: FINAL_CHECK_PROMPT,
    };
    const opening = tutorInstruction(body(config), undefined, false);
    expect(opening).toContain("course's final check");
    expect(opening).toContain('source "final"');
    expect(opening).not.toContain(FINAL_CHECK_PROMPT);
    const next = tutorInstruction(body(config, question), undefined, false);
    expect(next).toContain('next question');
    expect(next).toContain('"Is it 4?"');
  });

  it('adds the skill map and its rules only when the course has skills', () => {
    expect(skillMapPrompt([], true)).toBe('');
    const states = skillStates(courseSkills([{ id: 'a', order: 1, skill: 'Slope' }]), {});
    const withRecord = skillMapPrompt(states, true);
    expect(withRecord).toContain('"Slope": level 0/5');
    expect(withRecord).toContain('record_check');
    expect(withRecord).toContain('Never say levels');
    expect(skillMapPrompt(states, false)).not.toContain('record_check');
  });
});

describe('record_check', () => {
  const states = skillStates(
    courseSkills([{ id: 'a', order: 1, skill: 'Slope', learnerLevel: 2 }]),
    {},
  );

  it('keeps the answer and tells the tutor the new level', async () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const tool = buildRecordCheckTool({ skills: states, record, sceneId: 'scene-1' });
    const first = await tool.execute('c1', {
      skill: 'slope',
      result: 'independent',
      unprompted: false,
      note: 'got the sign right',
    });
    expect(record).toHaveBeenCalledWith({
      skill: 'Slope',
      sceneId: 'scene-1',
      evidence: expect.objectContaining({
        source: 'check',
        result: 'independent',
        unprompted: false,
        note: 'got the sign right',
      }),
    });
    expect(first.details).toMatchObject({ recorded: true, level: 3 });
    const second = await tool.execute('c2', {
      skill: 'Slope',
      result: 'independent',
      unprompted: true,
    });
    expect(second.details).toMatchObject({ level: 4 });
  });

  it('refuses a skill the course does not name', async () => {
    const record = vi.fn();
    const tool = buildRecordCheckTool({ skills: states, record });
    const result = await tool.execute('c1', {
      skill: 'Integrals',
      result: 'wrong',
      unprompted: false,
    });
    expect(result.isError).toBe(true);
    expect(record).not.toHaveBeenCalled();
  });
});
