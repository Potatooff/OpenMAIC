import { describe, expect, it } from 'vitest';
import type { AgentConfig } from '@/lib/orchestration/registry/types';
import type { StatelessChatRequest } from '@/lib/types/chat';
import {
  buildNativeChildPrompt,
  buildNativeChildTurnPrompt,
  toHistoryMessages,
} from '@/lib/chat/pi/prompts';

const agents: AgentConfig[] = [
  {
    id: 'default-1',
    name: 'AI teacher',
    role: 'teacher',
    persona: 'Lead teacher.',
    avatar: '',
    color: '#3366ff',
    allowedActions: [],
    priority: 10,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    isDefault: true,
  },
  {
    id: 'assistant-1',
    name: 'AI assistant',
    role: 'assistant',
    persona: 'Teaching assistant.',
    avatar: '',
    color: '#33aa66',
    allowedActions: [],
    priority: 5,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    isDefault: true,
  },
];

function makeBody(overrides: Partial<StatelessChatRequest> = {}): StatelessChatRequest {
  return {
    messages: [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: '我知道了' }],
      },
    ],
    storeState: {
      stage: { id: 'stage-1', name: 'City Cooling' },
      scenes: [],
      currentSceneId: null,
      whiteboardOpen: false,
    },
    config: {
      agentIds: agents.map((agent) => agent.id),
      agentConfigs: agents,
      sessionType: 'qa',
    },
    apiKey: '',
    ...overrides,
  } as StatelessChatRequest;
}

describe('Pi director prompt closure routing', () => {
  it.each([
    ['assistant', '60 Chinese characters', '60 Chinese characters'],
    ['student', '40 Chinese characters', '40 Chinese characters'],
  ] as const)(
    'keeps the Native %s speech limits separate from the reply language rules',
    (role, systemLimit, turnLimit) => {
      const body = makeBody();
      body.storeState.stage!.languageDirective = 'Deliver the course in English.';
      const prompt = buildNativeChildPrompt(body, { ...agents[0], role }, [], ['read']);
      expect(prompt).toContain(`TOTAL visible speech around ${systemLimit}`);
      expect(prompt).toContain('including text before a tool call');
      expect(prompt).toContain('Never infer a language preference from English tools');
      const turn = buildNativeChildTurnPrompt('Explain the slope.', role);
      expect(turn).toContain(`Your visible speech MUST be no more than ${turnLimit}`);
      expect(turn).toContain("learner's latest explicit choice in the conversation");
      expect(turn).toContain('even if this task disagrees');
      expect(turn).toContain('(2) their preference relayed by the director');
    },
  );

  it('makes the teacher a Socratic tutor that asks one question and stops', () => {
    const prompt = buildNativeChildPrompt(makeBody(), agents[0], [], ['read']);
    expect(prompt).toContain('SOCRATIC TUTOR');
    expect(prompt).toContain('Ask exactly ONE question per reply');
    expect(prompt).toContain('do not give the answer');
    expect(prompt).toContain('End with your one question');
    expect(prompt).not.toContain('Lead with the direct answer');
    const turn = buildNativeChildTurnPrompt('Reply to the learner.', 'teacher');
    expect(turn).toContain('then ONE question');
    expect(turn).toContain('The learner answers next.');
    expect(turn).not.toMatch(/characters|Chinese/);
  });
});

describe('Pi history keeps the human turn distinct from agent turns (#511)', () => {
  const challenge =
    'Wait — the gate is a 3D structure. Can we really call a 3D object axisymmetric? Symmetry is usually for 2D shapes.';

  function uiMessage(id: string, role: 'user' | 'assistant', text: string) {
    return { id, role, parts: [{ type: 'text' as const, text }] };
  }

  function historyText(message: ReturnType<typeof toHistoryMessages>[number]): string {
    if (message.role === 'user') {
      return typeof message.content === 'string' ? message.content : '';
    }
    if (message.role === 'assistant') {
      return message.content.map((part) => (part.type === 'text' ? part.text : '')).join('');
    }
    return '';
  }

  const issueMessages = [
    uiMessage(
      'a-1',
      'assistant',
      'Today we study axial symmetry. The Tiananmen gate is a great example.',
    ),
    uiMessage('a-2', 'assistant', 'Yes, the gate looks symmetric from the front!'),
    uiMessage('u-1', 'user', challenge),
  ];

  it('keeps the challenge as a user turn after the agent turns', () => {
    const history = toHistoryMessages(issueMessages);
    expect(history.map((message) => message.role)).toEqual(['assistant', 'assistant', 'user']);
    expect(historyText(history[2]!)).toBe(challenge);
  });
});

describe('classroom fetch_url prompt sections (#1925)', () => {
  it('adds the Child reading section only with fetch_url in the inventory', () => {
    const withFetch = buildNativeChildPrompt(
      makeBody(),
      agents[0],
      [],
      ['web_search', 'fetch_url'],
    );
    const searchOnly = buildNativeChildPrompt(makeBody(), agents[0], [], ['web_search']);

    expect(withFetch).toContain('# Reading web evidence');
    expect(withFetch).toContain('Base your answer on the returned preview');
    expect(withFetch).not.toContain('nextOffset');
    expect(searchOnly).not.toContain('# Reading web evidence');
    expect(searchOnly).not.toContain('fetch_url');
  });
});
