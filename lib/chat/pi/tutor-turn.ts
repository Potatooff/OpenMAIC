/**
 * One turn of the classroom chat: the Socratic tutor answers the learner.
 *
 * There is no Director choosing among classroom agents any more: the tutor
 * (the course's teacher) speaks every turn, with the current scene read for
 * it, and the learner answers next. That is one model call per turn instead
 * of a Director's call plus each agent's. The tutor asks one question at a
 * time (`prompts.ts`), records what an answer shows about the course's skills
 * (`record_check`) and can end a side chat (`close_session`).
 *
 * The events are the ones the Director loop sent, so the classroom and the
 * server-run turns read them as before.
 */
import type { AgentTool } from '@earendil-works/pi-agent-core';

import type { LanguageModel } from '@/lib/ai/core';
import { createCallLlmStreamFn } from '@/lib/agent/runtime/stream-fn';
import type { AgentLifecycleObserver, ToolEventObserver } from '@/lib/agent/runtime/tool-observer';
import type { WhiteboardPreview } from '@/lib/chat/pi/whiteboard-preview';
import type { AgentConfig } from '@/lib/orchestration/registry/types';
import type { AgentTurnSummary } from '@/lib/orchestration/types';
import type { ClassroomFetchUrlOptions } from '@/lib/server/agent-runtime/fetch-url';
import type { StatelessChatRequest } from '@/lib/types/chat';
import type { ThinkingConfig } from '@/lib/types/provider';
import type { WhiteboardRuntimeService } from '@/lib/whiteboard/runtime/store';
import { FINAL_CHECK_PROMPT } from '@/lib/tutor/final-check';
import { skillMapForPrompt, TARGET_LEVEL, type SkillState } from '@/lib/tutor/skill-map';

import type { ResolvedElementReference } from './element-reference';
import { getLatestLearnerText } from './prompts';
import { createAbortableSend } from './send';
import { buildCallAgentTool } from './tools/call-agent';
import { buildCloseSessionTool } from './tools/close-session';
import { buildReadSceneTool, type DirectorSceneEvidencePacket } from './tools/read-scene';
import { buildRecordCheckTool, type RecordEvidence } from './tools/record-check';
import type { NativeWebSearchConfig } from './tools/web-search';
import type { PiStreamFnFactory, SendEvent } from './types';

export interface TutorSkills {
  states: SkillState[];
  /** Keeps an answer's evidence; absent where nothing can be kept (no course saved). */
  record?: RecordEvidence;
}

export interface TutorTurnOptions {
  body: StatelessChatRequest;
  /** Set only for a turn the server runs again. */
  currentQuestionId?: string | null;
  /** Private confirmed history, kept outside the learner message list. */
  confirmedSummary?: { text: string; skip: number };
  elementReference?: ResolvedElementReference;
  /** Area state for the current Scene when it travels without a component reference. */
  interactiveStateNote?: string;
  agentConfigs: AgentConfig[];
  send: SendEvent;
  languageModel: LanguageModel;
  supportsToolImages?: boolean;
  whiteboardPreview?: WhiteboardPreview;
  onToolEvent?: ToolEventObserver;
  onLifecycleEvent?: AgentLifecycleObserver;
  createRunId?: () => string;
  streamFnFactory?: PiStreamFnFactory;
  thinkingConfig: ThinkingConfig;
  maxOutputTokens?: number;
  /** Accepted for the callers' sake; the tutor keeps no compacted history of its own. */
  contextWindow?: number;
  abortSignal: AbortSignal;
  signal: AbortSignal;
  nativeWebSearchConfig?: NativeWebSearchConfig;
  nativeWebFetch?: ClassroomFetchUrlOptions;
  nativeWhiteboardService?: WhiteboardRuntimeService;
  nativeWhiteboardStageId?: string;
  requestStartManualVisibilityRevision?: number;
  skills?: TutorSkills;
}

/** The agent who tutors: the teacher, else an assistant, else the first agent. */
export function pickTutor(agents: readonly AgentConfig[]): AgentConfig | undefined {
  return (
    agents.find((agent) => agent.role === 'teacher') ??
    agents.find((agent) => agent.role === 'assistant') ??
    agents[0]
  );
}

/** What the tutor is asked to do this turn. */
export function tutorInstruction(
  body: StatelessChatRequest,
  evidenceNote: string | undefined,
  replay: boolean,
): string {
  const { sessionType, discussionTopic, discussionPrompt } = body.config;
  const learnerText = replay ? undefined : getLatestLearnerText(body.messages);
  const opening = sessionType === 'discussion' && !body.messages.some((m) => m.role === 'user');
  const lines: string[] = [];
  const finalCheck = sessionType === 'discussion' && discussionPrompt === FINAL_CHECK_PROMPT;
  if (opening && finalCheck) {
    lines.push(
      "The learner asked for the course's final check.",
      'Run it one question at a time: one question per skill on the skill map, the weakest first, then one problem that needs several skills together.',
      'Record every answer with record_check, source "final". When the last answer is in, tell them in two or three sentences how it went and which skill to go back to, if any, then call close_session with endReason "lesson_complete".',
      'Start now with the first question.',
    );
  } else if (opening) {
    lines.push(
      `The lesson paused for a check on: ${discussionTopic || 'the slide just shown'}.`,
      ...(discussionPrompt
        ? [`Author's note for the check (for you only): ${discussionPrompt}`]
        : []),
      'Open it with one question that makes the learner predict, explain why or apply the idea, and stop.',
    );
  } else {
    if (sessionType === 'discussion' && discussionTopic && !finalCheck) {
      lines.push(
        `This chat is a check on: ${discussionTopic}.`,
        'Once the learner has shown they have it, or has answered a re-test after you explained it, say one short line and call close_session with endReason "back_to_lesson", so the lesson goes on.',
      );
    }
    if (finalCheck) {
      lines.push(
        'This chat is the course\'s final check: go on with its next question, one per skill, then the joined problem, recording each answer with source "final".',
      );
    }
    lines.push(
      learnerText
        ? `Reply to the learner's latest message, as their tutor. It reads: ${JSON.stringify(learnerText)}`
        : "Reply to the learner's latest message, as their tutor.",
    );
  }
  if (evidenceNote) lines.push('', evidenceNote);
  return lines.join('\n');
}

/** What the tutor is told about this chat, whatever the course. */
export const TUTOR_CHAT_RULES = [
  '',
  '# This chat',
  '- You are the only one who speaks here: no classmates, no other agents.',
  '- When the learner says they are done, thanks you and stops, or asks to go back to the lesson, say one short closing line and call `close_session`, with no question.',
].join('\n');

/** The skill map section of the tutor's system prompt, or nothing without skills. */
export function skillMapPrompt(states: readonly SkillState[], canRecord: boolean): string {
  if (states.length === 0) return '';
  return [
    '',
    '# Skill map of this course',
    `Levels: 0 unaware, 1 heard of it, 2 can follow along, 3 can do with help, 4 can do alone, 5 can teach it and handle edge cases. The course aims for ${TARGET_LEVEL}.`,
    skillMapForPrompt(states),
    '',
    '# Using the skill map',
    ...(canRecord
      ? [
          '- After each learner answer that shows where they stand on one of these skills, call `record_check` once for that skill, before you speak. Use the skill name exactly as listed.',
          '- result: "independent" when they got it right on their own; "with_help" when they needed a hint or a narrower question, or got it right but hesitated at the key step; "wrong" when they got it wrong or said they did not know.',
          '- unprompted: true only when they recalled it without being told in this chat just before, such as a re-test of an earlier skill.',
          '- edgeCase: true when they handled an edge case or a tricky variant; teachBack: true when they explained it clearly enough to teach it.',
          '- Record only what the answer shows. A vague or half-right answer is not "independent".',
        ]
      : []),
    '- Aim your questions at the skill the current scene teaches, and at skills below the target.',
    '- Now and then, when an answer is right, re-test an earlier skill without warning: the lowest one, or the one checked longest ago.',
    '- A skill at 4 gets an edge case or a "teach it back to me" question, which is how it reaches 5.',
    '- In a spoken answer, "[pause 2.4s]" marks a measured pause and "um" a hesitation: ask about the step where they fall.',
    '- Never say levels, scores, skill-map words or tool names aloud.',
  ].join('\n');
}

export async function runTutorTurn(opts: TutorTurnOptions): Promise<void> {
  const signal = AbortSignal.any([opts.signal, opts.abortSignal]);
  if (signal.aborted) return;
  const send = createAbortableSend(opts.send, signal);
  const tutor = pickTutor(opts.agentConfigs);
  if (!tutor) throw new Error('The classroom has no agent to tutor');

  const replay = opts.currentQuestionId !== undefined && opts.currentQuestionId !== null;
  const body: StatelessChatRequest = opts.confirmedSummary
    ? { ...opts.body, messages: opts.body.messages.slice(opts.confirmedSummary.skip) }
    : opts.body;

  // The current scene is read for the tutor every turn; it can read others.
  const evidence = new Map<string, DirectorSceneEvidencePacket>();
  const readScene = buildReadSceneTool({
    body,
    onEvidence: (packet) => evidence.set(packet.details.sceneId, packet),
  });
  const currentSceneId = body.storeState.currentSceneId;
  if (currentSceneId && body.storeState.scenes.some((scene) => scene.id === currentSceneId)) {
    await readScene.execute('tutor-current-scene', { sceneId: currentSceneId }, signal);
  }

  let sessionClosed = false;
  let endReason: string | undefined;
  let visible = false;
  let failedOrEmpty = false;
  let actions = 0;
  let providerError: unknown;
  const responses: AgentTurnSummary[] = [];
  const skills = opts.skills?.states ?? [];
  const record = opts.skills?.record;

  const extraTools: AgentTool[] = [
    buildCloseSessionTool({
      closeSession: async (data) => {
        if (sessionClosed) return false;
        sessionClosed = true;
        endReason = data.endReason;
        return true;
      },
    }),
    ...(skills.length > 0 && record
      ? [buildRecordCheckTool({ skills, record, sceneId: currentSceneId ?? undefined })]
      : []),
  ];

  const requestStartCurrentScene = (() => {
    const scene = currentSceneId
      ? body.storeState.scenes.find((candidate) => candidate.id === currentSceneId)
      : undefined;
    if (!scene) return undefined;
    const elementIds =
      scene.content.type === 'slide'
        ? scene.content.canvas.elements
            .map((element) => element.id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
    return Object.freeze({
      sceneId: scene.id,
      sceneType: scene.content.type,
      elementIds: Object.freeze(elementIds),
    });
  })();

  const elementReferenceEvidence =
    opts.elementReference || opts.interactiveStateNote
      ? Object.freeze({
          content: [opts.elementReference?.childEvidence, opts.interactiveStateNote]
            .filter(Boolean)
            .join('\n\n'),
          ...(opts.elementReference ? { metadata: opts.elementReference.evidence } : {}),
        })
      : undefined;

  const turn = buildCallAgentTool({
    body,
    agentConfigs: [tutor],
    send,
    languageModel: opts.languageModel,
    supportsToolImages: opts.supportsToolImages,
    whiteboardPreview: opts.whiteboardPreview,
    onToolEvent: opts.onToolEvent,
    onLifecycleEvent: opts.onLifecycleEvent,
    createRunId: opts.createRunId,
    // A provider failure is the turn's: it reaches the learner as the error it is.
    streamFnFactory: (options, agent) =>
      (opts.streamFnFactory ?? createCallLlmStreamFn)(
        {
          ...options,
          onError: (error) => {
            providerError ??= error;
            options.onError?.(error);
          },
        },
        agent,
      ),
    onAgentDone: (summary, outcome) => {
      responses.push(summary);
      if (summary.contentPreview.trim()) visible = true;
      if (outcome?.failed || (!summary.contentPreview.trim() && summary.actionCount === 0)) {
        failedOrEmpty = true;
      }
    },
    onActionDone: () => {
      actions += 1;
    },
    thinkingConfig: opts.thinkingConfig,
    maxOutputTokens: opts.maxOutputTokens,
    abortSignal: signal,
    getAgentResponses: () => [...(body.directorState?.agentResponses ?? []), ...responses],
    nativeWebSearchConfig: opts.nativeWebSearchConfig,
    nativeWebFetch: opts.nativeWebFetch,
    nativeWhiteboardService: opts.nativeWhiteboardService,
    nativeWhiteboardStageId: opts.nativeWhiteboardStageId,
    requestStartManualVisibilityRevision: opts.requestStartManualVisibilityRevision ?? 0,
    requestStartCurrentScene,
    takeSceneEvidence: () => {
      if (evidence.size === 0) return undefined;
      const packets = [...evidence.values()];
      evidence.clear();
      return {
        content: packets.map((packet) => packet.content).join('\n\n'),
        metadata: packets.map((packet) => ({
          sceneId: packet.details.sceneId,
          title: packet.details.title,
          sceneType: packet.details.sceneType,
          order: packet.details.order,
          revision: packet.details.revision,
          source: packet.details.source,
        })),
      };
    },
    elementReferenceEvidence,
    extraTools: [readScene, ...extraTools],
    extraSystemPrompt: TUTOR_CHAT_RULES + skillMapPrompt(skills, Boolean(record)),
  });

  try {
    const directorEvidence = [opts.elementReference?.directorSummary, opts.interactiveStateNote]
      .filter(Boolean)
      .join('\n');
    await turn.execute(
      'tutor-turn',
      {
        agentId: tutor.id,
        instruction: tutorInstruction(body, directorEvidence || undefined, replay),
      },
      signal,
    );
    if (signal.aborted) return;
    if (providerError !== undefined && !visible) throw providerError;
    if (!sessionClosed) await send({ type: 'cue_user', data: { fromAgentId: tutor.id } });
    await send({
      type: 'done',
      data: {
        totalActions: actions,
        totalAgents: responses.length,
        agentHadContent: visible || actions > 0,
        teachingAgentFailedOrEmpty: failedOrEmpty,
        cueUserReceived: !sessionClosed,
        sessionClosed,
        endReason,
        directorState: {
          turnCount: responses.length,
          agentResponses: [...(body.directorState?.agentResponses ?? []), ...responses],
          whiteboardLedger: [],
        },
      },
    });
  } catch (error) {
    if (!signal.aborted) throw error;
  }
}
