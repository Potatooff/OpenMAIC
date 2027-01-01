import {
  listClassroomSkills,
  availableSkillsPromptBlock,
  createNativeSkillReadTool,
} from '@/lib/server/agent-runtime/skills';
import { createChildTailStateTransform } from '../child-tail-state';
import type { WhiteboardPreview } from '@/lib/chat/pi/whiteboard-preview';
import { formatChildResult } from './child-result';
import { createAbortableSend } from '../send';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { Type, type Static } from 'typebox';
import type { LanguageModel } from '@/lib/ai/core';
import { nanoid } from 'nanoid';
import {
  getAgentToolAttemptKey,
  type AgentLifecycleObserver,
  type ToolEventObserver,
} from '@/lib/agent/runtime/tool-observer';
import { runNativeChild } from '@/lib/agent/runtime/run-native-child';
import { AgentToolTimeoutError } from '@/lib/agent/runtime/tool-timeout';
import { createCallLlmStreamFn } from '@/lib/agent/runtime/stream-fn';
import type { AgentConfig } from '@/lib/orchestration/registry/types';
import type { AgentTurnSummary, WhiteboardActionRecord } from '@/lib/orchestration/types';
import type { ThinkingConfig } from '@/lib/types/provider';
import type { DirectorSceneEvidenceMetadata } from './read-scene';
import { buildNativeWebSearchTool, type NativeWebSearchConfig } from './web-search';
import type { ClassroomFetchUrlOptions } from '@/lib/server/agent-runtime/fetch-url';
import type { StatelessChatRequest } from '@/lib/types/chat';
import {
  buildNativeChildPrompt,
  buildNativeChildTurnPrompt,
  createVisibleSpeechDeltaSanitizer,
  toHistoryMessages,
} from '../prompts';
import type { PiStreamFnFactory, SendEvent } from '../types';
import { buildNativeSlideActionTools } from './native-spotlight';
import { buildNativeWhiteboardTools } from './native-whiteboard';
import { createNativeWhiteboardObservation } from '../whiteboard-observation';
import type { WhiteboardRuntimeService } from '@/lib/whiteboard/runtime/store';
import type { ElementReferenceEvidence } from '../element-reference';

const CallAgentParams = Type.Object({
  agentId: Type.String({
    description: 'ID of the classroom agent that should speak next.',
  }),
  instruction: Type.String({
    description: 'Specific instruction and context for the selected agent response.',
  }),
});

type CallAgentParams = Static<typeof CallAgentParams>;

type RuntimeEvidenceAttachment<TMetadata> = Readonly<{
  content: string;
  metadata: Readonly<TMetadata>;
}>;

export type RequestStartCurrentScene = Readonly<{
  sceneId: string;
  sceneType: string;
  elementIds: readonly string[];
}>;

function abortChildError(...signals: Array<AbortSignal | undefined>): Error {
  const aborted = signals.find((signal) => signal?.aborted);
  if (aborted?.reason instanceof Error) return aborted.reason;
  return new DOMException(
    typeof aborted?.reason === 'string' ? aborted.reason : 'Operation aborted',
    'AbortError',
  );
}

function agentToolTimeout(signal: AbortSignal | undefined): AgentToolTimeoutError | undefined {
  return signal?.aborted && signal.reason instanceof AgentToolTimeoutError
    ? signal.reason
    : undefined;
}

/**
 * Omitted for a normal turn. `completed: false` means the call never produced a
 * result (tool timeout) and is not counted as an agent turn. `failed` marks a
 * provider error, timeout or exhausted run, whether or not partial output was kept.
 */
type AgentTurnOutcome = { completed: boolean; failed?: boolean };

/** The ids of the video elements on the request-start current slide. */
function currentSlideVideoIds(
  body: StatelessChatRequest,
  scene: RequestStartCurrentScene | undefined,
): Set<string> {
  if (scene?.sceneType !== 'slide') return new Set();
  const current = body.storeState.scenes.find((candidate) => candidate.id === scene.sceneId);
  if (current?.content.type !== 'slide') return new Set();
  return new Set(
    current.content.canvas.elements
      .filter((element) => element.type === 'video' && typeof element.id === 'string')
      .map((element) => element.id),
  );
}

export function buildCallAgentTool(opts: {
  body: StatelessChatRequest;
  agentConfigs: AgentConfig[];
  send: SendEvent;
  languageModel: LanguageModel;
  supportsToolImages?: boolean;
  whiteboardPreview?: WhiteboardPreview;
  onToolEvent?: ToolEventObserver;
  onLifecycleEvent?: AgentLifecycleObserver;
  createRunId?: () => string;
  streamFnFactory?: PiStreamFnFactory;
  onAgentDone: (summary: AgentTurnSummary, outcome?: AgentTurnOutcome) => void;
  onActionDone: (record?: WhiteboardActionRecord) => void;
  thinkingConfig: ThinkingConfig;
  maxOutputTokens?: number;
  abortSignal: AbortSignal;
  getAgentResponses: () => AgentTurnSummary[];
  nativeWebSearchConfig?: NativeWebSearchConfig;
  /** Reader and workspace resolved for this request's Native Children. */
  nativeWebFetch?: ClassroomFetchUrlOptions;
  nativeWhiteboardService?: WhiteboardRuntimeService;
  nativeWhiteboardStageId?: string;
  requestStartManualVisibilityRevision?: number;
  requestStartCurrentScene?: RequestStartCurrentScene;
  isUserCued?: () => boolean;
  isSessionClosed?: () => boolean;
  takeSceneEvidence?: () => RuntimeEvidenceAttachment<DirectorSceneEvidenceMetadata[]> | undefined;
  // `metadata` is absent when only area state travels, so no element identity and
  // no Spotlight authorization can be derived from it.
  elementReferenceEvidence?: Readonly<{
    content: string;
    metadata?: Readonly<ElementReferenceEvidence>;
  }>;
  /** More tools for the agent, such as the tutor's `record_check`. */
  extraTools?: AgentTool[];
  /** Appended to the agent's system prompt, such as the tutor's skill map. */
  extraSystemPrompt?: string;
}): AgentTool<typeof CallAgentParams> & { awaitAbortCleanup: true } {
  return {
    name: 'call_agent',
    label: 'Call classroom agent',
    description:
      'Ask one classroom agent to produce the next in-class response. Use this before giving your final director decision.',
    parameters: CallAgentParams,
    executionMode: 'sequential',
    awaitAbortCleanup: true,
    execute: async (_toolCallId: string, params: CallAgentParams, signal?: AbortSignal) => {
      const parentAttempt = getAgentToolAttemptKey();
      if (opts.isSessionClosed?.()) {
        return {
          content: [
            {
              type: 'text',
              text: 'The classroom session is already closed. Finish the director loop without calling another agent.',
            },
          ],
          details: { skipped: true, reason: 'session_closed' },
        };
      }

      if (opts.isUserCued?.()) {
        return {
          content: [
            {
              type: 'text',
              text: 'The user has already been cued. Finish the director loop without calling another agent.',
            },
          ],
          details: { skipped: true, reason: 'user_already_cued' },
        };
      }

      const agent = opts.agentConfigs.find((candidate) => candidate.id === params.agentId);
      if (!agent) {
        const availableAgentIds = opts.agentConfigs.map((candidate) => candidate.id).join(', ');
        return {
          content: [
            {
              type: 'text',
              text: `Agent "${params.agentId}" is not available. Available agents: ${availableAgentIds || 'none'}.`,
            },
          ],
          details: {
            skipped: true,
            reason: 'invalid_agent_id',
            requestedAgentId: params.agentId,
            availableAgentIds: opts.agentConfigs.map((candidate) => candidate.id),
          },
        };
      }

      // read_scene evidence remains pending/take-once. Selected-element evidence is
      // immutable request context and is attached to every valid child delegation,
      // including retries and handoffs after an earlier child failure.
      const sceneEvidence = opts.takeSceneEvidence?.();
      const elementReferenceEvidence = opts.elementReferenceEvidence;
      const capturedScene = opts.requestStartCurrentScene;
      const hasMatchingCurrentSceneEvidence = Boolean(
        capturedScene &&
        capturedScene.sceneType === 'slide' &&
        sceneEvidence?.metadata.some(
          (metadata) =>
            metadata.sceneId === capturedScene.sceneId && metadata.sceneType === 'slide',
        ),
      );
      const spotlightElementIds = hasMatchingCurrentSceneEvidence
        ? [...(capturedScene?.elementIds ?? [])]
        : [];
      if (
        capturedScene &&
        elementReferenceEvidence?.metadata?.kind === 'slide_element' &&
        elementReferenceEvidence.metadata.sceneId === capturedScene.sceneId &&
        !spotlightElementIds.includes(elementReferenceEvidence.metadata.elementId)
      ) {
        spotlightElementIds.push(elementReferenceEvidence.metadata.elementId);
      }

      const childAbort = new AbortController();
      const abortFromRequest = () => childAbort.abort(opts.abortSignal.reason);
      const abortFromTool = () => childAbort.abort(signal?.reason);
      if (opts.abortSignal.aborted) abortFromRequest();
      else opts.abortSignal.addEventListener('abort', abortFromRequest, { once: true });
      if (signal?.aborted) abortFromTool();
      else signal?.addEventListener('abort', abortFromTool, { once: true });
      const send = createAbortableSend(opts.send, childAbort.signal);
      try {
        childAbort.signal.throwIfAborted();
        const messageId = nanoid();
        let actionCount = 0;

        await send({
          type: 'agent_start',
          data: {
            messageId,
            agentId: agent.id,
            agentName: agent.name,
            agentAvatar: agent.avatar,
            agentColor: agent.color,
          },
        });

        const isExplainer =
          agent.role === 'teacher' ||
          (agent.role === 'assistant' &&
            !opts.agentConfigs.some((candidate) => candidate.role === 'teacher'));
        const classroomSkills = isExplainer ? await listClassroomSkills() : [];
        const activatedSkills: string[] = [];
        const whiteboardObservation = createNativeWhiteboardObservation();
        const slideActionTools = buildNativeSlideActionTools({
          agent,
          messageId,
          send,
          authorizedElementIds: new Set(spotlightElementIds),
          videoElementIds: currentSlideVideoIds(opts.body, capturedScene),
        });
        const nativeTools: AgentTool[] = [
          ...(classroomSkills.length
            ? [
                createNativeSkillReadTool(classroomSkills, (skill) => {
                  if (!activatedSkills.includes(skill.name)) activatedSkills.push(skill.name);
                }),
              ]
            : []),
          ...slideActionTools,
          ...(opts.nativeWhiteboardService && opts.nativeWhiteboardStageId
            ? buildNativeWhiteboardTools({
                agent,
                messageId,
                send,
                service: opts.nativeWhiteboardService,
                stageId: opts.nativeWhiteboardStageId,
                requestStartWhiteboardOpen: opts.body.storeState.whiteboardOpen,
                requestStartManualVisibilityRevision:
                  opts.requestStartManualVisibilityRevision ?? 0,
                observation: whiteboardObservation,
              })
            : []),
        ];
        nativeTools.push(...(opts.extraTools ?? []));
        const webTools: AgentTool[] = [
          buildNativeWebSearchTool({ config: opts.nativeWebSearchConfig }),
        ];
        if (opts.nativeWebFetch) {
          const { buildFetchUrlTool } = await import('@/lib/server/agent-runtime/fetch-url');
          webTools.push(buildFetchUrlTool(opts.nativeWebFetch));
        }
        for (const tool of webTools) {
          nativeTools.push({
            ...tool,
            async execute(actionId, params, signal, onUpdate) {
              await send({
                type: 'action',
                data: {
                  actionId,
                  actionName: tool.name,
                  params: {},
                  agentId: agent.id,
                  messageId,
                },
              });
              return tool.execute(actionId, params, signal, onUpdate);
            },
          });
        }
        const availableToolNames = nativeTools.map((tool) => tool.name);
        const sanitizeNativeDelta = createVisibleSpeechDeltaSanitizer();
        const nativeResult = await runNativeChild({
          toolObserver:
            opts.onToolEvent || opts.onLifecycleEvent
              ? {
                  identity: { actor: 'child', agentId: agent.id, messageId },
                  runId: opts.createRunId?.(),
                  createRunId: opts.createRunId,
                  parentAttempt,
                  onEvent: opts.onToolEvent,
                  onLifecycleEvent: opts.onLifecycleEvent,
                }
              : undefined,
          streamFn: (opts.streamFnFactory ?? createCallLlmStreamFn)(
            {
              languageModel: opts.languageModel,
              source: 'pi-chat-native-child',
              supportsToolImages: opts.supportsToolImages,
              includeUserImages: opts.supportsToolImages === true,
              thinkingConfig: opts.thinkingConfig,
              maxOutputTokens: opts.maxOutputTokens,
              abortSignal: childAbort.signal,
            },
            agent,
          ),
          systemPrompt:
            buildNativeChildPrompt(
              opts.body,
              agent,
              opts.getAgentResponses(),
              availableToolNames,
              capturedScene,
            ) +
            '\n' +
            availableSkillsPromptBlock(classroomSkills) +
            (opts.extraSystemPrompt ? `\n${opts.extraSystemPrompt}` : ''),
          prompt: buildNativeChildTurnPrompt(params.instruction, agent.role, {
            scene: sceneEvidence?.content,
            element: elementReferenceEvidence?.content,
            spotlightElementIds,
          }),
          tools: nativeTools,
          transformContext: availableToolNames.includes('wb_read')
            ? createChildTailStateTransform({
                preview: opts.whiteboardPreview,
                service: opts.nativeWhiteboardService,
                stageId: opts.nativeWhiteboardStageId,
                agentId: agent.id,
                messageId,
                observation: whiteboardObservation,
              })
            : undefined,
          allowedToolNames: new Set(availableToolNames),
          history: toHistoryMessages(opts.body.messages),
          abortSignal: childAbort.signal,
          onVisibleTextDelta: async (delta) => {
            const visibleDelta = sanitizeNativeDelta(delta);
            if (!visibleDelta) return '';
            await send({ type: 'text_delta', data: { content: visibleDelta, messageId } });
            return visibleDelta;
          },
          onDispatchedAction: () => {
            actionCount += 1;
            opts.onActionDone();
          },
        });
        const finalText = nativeResult.visibleOutput.trim();
        const toolTimeout = agentToolTimeout(signal);
        if (toolTimeout) {
          await opts.send({ type: 'agent_end', data: { messageId, agentId: agent.id } });
          opts.onAgentDone(
            {
              agentId: agent.id,
              agentName: agent.name,
              contentPreview: finalText.slice(0, 300),
              actionCount,
              whiteboardActions: [],
              actionWarnings: [],
            },
            { completed: false, failed: true },
          );
          throw toolTimeout;
        }
        if (nativeResult.status === 'cancelled' || opts.abortSignal.aborted || signal?.aborted) {
          throw abortChildError(opts.abortSignal, signal);
        }

        const formatted = formatChildResult({
          agentName: agent.name,
          text: finalText,
          actionCount,
          status: nativeResult.status,
          stopReason: nativeResult.stopReason,
        });
        await send({ type: 'agent_end', data: { messageId, agentId: agent.id } });
        childAbort.signal.throwIfAborted();
        const nativeSummary = {
          agentId: agent.id,
          agentName: agent.name,
          contentPreview: finalText.slice(0, 300),
          actionCount,
          whiteboardActions: [],
          actionWarnings: [],
        };
        if (formatted.isError) opts.onAgentDone(nativeSummary, { completed: true, failed: true });
        else opts.onAgentDone(nativeSummary);

        return {
          content: [
            {
              type: 'text',
              text: formatted.text,
            },
          ],
          details: {
            agentId: agent.id,
            agentName: agent.name,
            text: finalText,
            runtimeMode: 'native',
            availableToolNames,
            nativeChildRun: nativeResult,
            availableSkills: classroomSkills.map((skill) => skill.name),
            activatedSkills,
            ...(sceneEvidence ? { sceneEvidence: sceneEvidence.metadata } : {}),
            ...(elementReferenceEvidence?.metadata
              ? {
                  elementReferenceEvidence: elementReferenceEvidence.metadata,
                }
              : {}),
          },
          ...(formatted.isError ? { isError: true } : {}),
        };
      } finally {
        opts.abortSignal.removeEventListener('abort', abortFromRequest);
        signal?.removeEventListener('abort', abortFromTool);
      }
    },
  };
}
