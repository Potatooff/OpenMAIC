/**
 * Debug suite: the trace recorder, the replayer and the trace viewer themselves.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ streamLLM: vi.fn() }));
vi.mock('@/lib/ai/llm', () => ({ streamLLM: mocks.streamLLM }));

import { normalizeContext } from '@earendil-works/pi-ai';
import { createCallLlmStreamFn } from '@/lib/agent/runtime/stream-fn';
import {
  createFileTraceSink,
  createMemoryTraceSink,
  parseTrace,
  traceSinkFromEnv,
  traceStreamFn,
  type ModelCallEvent,
} from '@/lib/agent/debug/trace';
import {
  assistantMessage,
  createReplayStreamFn,
  loadTrace,
  scriptedStreamFn,
} from '@/lib/agent/debug/replay';
import { fixturePath } from './helpers';

const model = {} as never;
const request = (text: string, systemPrompt = 'system') =>
  normalizeContext({
    systemPrompt,
    tools: [{ name: 'lookup', description: 'Look something up', parameters: { type: 'object' } }],
    messages: [{ role: 'user', content: text, timestamp: 0 }],
  });

afterEach(() => {
  vi.unstubAllEnvs();
  mocks.streamLLM.mockReset();
});

describe('trace recorder', () => {
  it('passes events through unchanged and records request, reply, usage and timing', async () => {
    const sink = createMemoryTraceSink();
    const message = assistantMessage({
      thinking: 'look it up',
      text: 'Let me check.',
      toolCalls: [{ id: 'c1', name: 'lookup', arguments: { q: 'limits' } }],
      usage: { input: 100, output: 20 },
    });
    const traced = traceStreamFn(scriptedStreamFn([message]), {
      source: 'unit',
      sink,
      label: 'session-1',
    });
    const stream = await traced(model, request('What is a limit?'));
    const types: string[] = [];
    for await (const event of stream) types.push(event.type);
    expect(types[0]).toBe('start');
    expect(types).toContain('text_delta');
    expect(types).toContain('toolcall_end');
    expect(types.at(-1)).toBe('done');
    expect((await stream.result()).content).toEqual(message.content);

    await vi.waitFor(() => expect(sink.events).toHaveLength(2));
    expect(sink.events[0]).toMatchObject({
      type: 'trace_start',
      source: 'unit',
      label: 'session-1',
    });
    const call = sink.events[1] as ModelCallEvent;
    expect(call.request).toMatchObject({
      systemPrompt: { chars: 6 },
      messages: { total: 1, user: 1 },
      tools: ['lookup'],
      lastUser: 'What is a limit?',
    });
    expect(call.response).toMatchObject({
      stopReason: 'toolUse',
      text: 'Let me check.',
      thinkingChars: 10,
      toolCalls: [{ id: 'c1', name: 'lookup', arguments: { q: 'limits' } }],
      usage: { input: 100, output: 20, totalTokens: 120 },
    });
    expect(call.timing.firstDeltaMs).toBeGreaterThanOrEqual(0);
    expect(call.timing.durationMs).toBeGreaterThanOrEqual(call.timing.firstDeltaMs!);
  });

  it('records a failed call as an error, never a rejected stream', async () => {
    const sink = createMemoryTraceSink();
    const traced = traceStreamFn(
      () => {
        throw new Error('provider exploded');
      },
      { source: 'unit', sink },
    );
    const result = await (await traced(model, request('hi'))).result();
    expect(result).toMatchObject({ stopReason: 'error', errorMessage: 'provider exploded' });
  });

  it('writes one JSONL file per trace, readable with parseTrace', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-trace-'));
    try {
      const sink = createFileTraceSink(dir);
      const traced = traceStreamFn(
        scriptedStreamFn([assistantMessage({ text: 'a' }), assistantMessage({ text: 'b' })]),
        {
          source: 'agent-runtime',
          sink,
        },
      );
      await (await traced(model, request('one'))).result();
      await (await traced(model, request('two'))).result();
      await vi.waitFor(async () => {
        await sink.flush!();
        const [day] = readdirSync(dir);
        const [file] = readdirSync(join(dir, day!));
        expect(file).toMatch(/^agent-runtime-.+\.jsonl$/);
        const events = parseTrace(readFileSync(join(dir, day!, file!), 'utf8'));
        expect(events.map((event) => event.type)).toEqual([
          'trace_start',
          'model_call',
          'model_call',
        ]);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is off unless OPENMAIC_AGENT_TRACE is set', () => {
    vi.stubEnv('OPENMAIC_AGENT_TRACE', '');
    expect(traceSinkFromEnv()).toBeUndefined();
    vi.stubEnv('OPENMAIC_AGENT_TRACE', '/tmp/openmaic-traces-test');
    expect(traceSinkFromEnv()).toBeDefined();
  });
});

describe('replay', () => {
  it('serves the recorded replies in order and reports drift and exhaustion', async () => {
    const sink = createMemoryTraceSink();
    const traced = traceStreamFn(scriptedStreamFn([assistantMessage({ text: 'first' })]), {
      source: 'unit',
      sink,
    });
    await (await traced(model, request('q'))).result();
    await vi.waitFor(() => expect(sink.events).toHaveLength(2));

    const replay = createReplayStreamFn(sink.events);
    const replayed = await (await replay(model, request('q', 'a different prompt'))).result();
    expect(replayed.content).toEqual([{ type: 'text', text: 'first' }]);
    expect(replay.mismatches).toMatchObject([{ index: 0, field: 'systemPrompt' }]);

    const extra = await (await replay(model, request('q'))).result();
    expect(extra.stopReason).toBe('error');
    expect(replay.mismatches.at(-1)).toMatchObject({ index: 1, field: 'exhausted' });
  });

  it('replaces the connector with a recording when OPENMAIC_AGENT_REPLAY is set', async () => {
    vi.stubEnv('OPENMAIC_AGENT_REPLAY', fixturePath('workbench-tool-loop'));
    mocks.streamLLM.mockImplementation(() => {
      throw new Error('a replay must not reach the model');
    });
    const streamFn = createCallLlmStreamFn({ languageModel: {} as never, source: 'agent-runtime' });
    const recorded = loadTrace(fixturePath('workbench-tool-loop'));
    const first = recorded.find((event): event is ModelCallEvent => event.type === 'model_call')!;
    const reply = await (
      await streamFn(model, request('Make a short lesson on derivatives with a quiz.'))
    ).result();
    expect(reply.content).toEqual(first.message.content);
    expect(mocks.streamLLM).not.toHaveBeenCalled();
  });
});

describe('trace viewer (pnpm agent:trace)', () => {
  const cli = (...args: string[]) =>
    spawnSync(process.execPath, [join(process.cwd(), 'scripts/agent-trace.mjs'), ...args], {
      encoding: 'utf8',
    });

  it('shows a trace as a timeline of model and tool calls', () => {
    const out = cli('show', fixturePath('workbench-tool-loop'));
    expect(out.status).toBe(0);
    expect(out.stdout).toContain('agent-runtime');
    expect(out.stdout).toContain('3 model calls, 2 tool calls');
    expect(out.stdout).toContain('→ add_scene({"title":"Derivatives","kind":"slide"})');
    expect(out.stdout).toContain('↳ ✓ add_scene');
  });

  it('lists traces and writes the HTML viewer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'agent-trace-html-'));
    try {
      const listed = cli('list', join(process.cwd(), 'tests/agent-debug/fixtures'));
      expect(listed.status).toBe(0);
      expect(listed.stdout).toContain('pi-chat-director');
      const out = join(dir, 'view.html');
      const html = cli('html', join(process.cwd(), 'tests/agent-debug/fixtures'), out);
      expect(html.status).toBe(0);
      const page = readFileSync(out, 'utf8');
      expect(page).toContain('<title>Poet agent traces</title>');
      expect(page).toContain('add_scene');
      expect(page).not.toMatch(/<\/script>[\s\S]*<\/script>[\s\S]*<\/script>/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
