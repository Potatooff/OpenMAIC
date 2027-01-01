/**
 * `record_check`: the tutor notes what one learner answer showed about one of
 * the course's skills. The level is worked out from all such answers
 * (`lib/tutor/skill-map.ts`), never set by the tutor.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Static } from 'typebox';

import {
  LEVEL_NAMES,
  levelOf,
  skillKey,
  type SkillEvidence,
  type SkillState,
} from '@/lib/tutor/skill-map';

const RecordCheckParams = Type.Object({
  skill: Type.String({ description: 'The skill, named exactly as the skill map lists it.' }),
  result: Type.Union(
    [Type.Literal('independent'), Type.Literal('with_help'), Type.Literal('wrong')],
    { description: 'How the answer went.' },
  ),
  unprompted: Type.Boolean({
    description: 'True only when the learner recalled it without being told just before.',
  }),
  edgeCase: Type.Optional(Type.Boolean({ description: 'They handled an edge case.' })),
  teachBack: Type.Optional(
    Type.Boolean({ description: 'They explained it clearly enough to teach it.' }),
  ),
  source: Type.Optional(
    Type.Union([Type.Literal('check'), Type.Literal('final')], {
      description: '"final" during the final check; "check" otherwise.',
    }),
  ),
  note: Type.Optional(
    Type.String({ description: 'A few words on what the answer showed, such as the mistake.' }),
  ),
});

type RecordCheckParams = Static<typeof RecordCheckParams>;

export type RecordEvidence = (item: {
  skill: string;
  sceneId?: string;
  evidence: SkillEvidence;
}) => Promise<void>;

const MAX_NOTE_CHARS = 200;

export function buildRecordCheckTool(opts: {
  skills: readonly SkillState[];
  record: RecordEvidence;
  sceneId?: string;
}): AgentTool<typeof RecordCheckParams> {
  // The answers recorded this turn count on top of the stored ones.
  const evidence = new Map(opts.skills.map((skill) => [skill.id, [...skill.evidence]]));
  return {
    name: 'record_check',
    label: 'Record a check',
    description:
      'Record what one learner answer showed about one skill of the course. Call it once per answer that tells you something, before you speak. It changes nothing the learner sees.',
    parameters: RecordCheckParams,
    executionMode: 'sequential',
    execute: async (_toolCallId, params: RecordCheckParams) => {
      const skill = opts.skills.find((candidate) => candidate.id === skillKey(params.skill));
      if (!skill) {
        return {
          content: [
            {
              type: 'text',
              text: `No skill is named ${JSON.stringify(params.skill)}. Use one of: ${opts.skills.map((s) => JSON.stringify(s.name)).join(', ')}.`,
            },
          ],
          details: { recorded: false, reason: 'unknown_skill' },
          isError: true,
        };
      }
      const item: SkillEvidence = {
        at: new Date().toISOString(),
        source: params.source ?? 'check',
        result: params.result,
        unprompted: params.unprompted,
        ...(params.edgeCase ? { edgeCase: true } : {}),
        ...(params.teachBack ? { teachBack: true } : {}),
        ...(params.note?.trim() ? { note: params.note.trim().slice(0, MAX_NOTE_CHARS) } : {}),
      };
      try {
        await opts.record({ skill: skill.name, sceneId: opts.sceneId, evidence: item });
      } catch {
        return {
          content: [
            { type: 'text', text: 'The answer could not be kept this time. Go on teaching.' },
          ],
          details: { recorded: false, reason: 'store_failed' },
        };
      }
      const list = [...(evidence.get(skill.id) ?? []), item];
      evidence.set(skill.id, list);
      const level = levelOf(skill.startLevel, list);
      return {
        content: [
          {
            type: 'text',
            text: `Recorded. ${skill.name} is now at level ${level}/5 (${LEVEL_NAMES[level]}). Don't mention it.`,
          },
        ],
        details: { recorded: true, skill: skill.name, level },
      };
    },
  };
}
