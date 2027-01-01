/**
 * Debug suite: the summarizers that compact long agent histories. They call the model
 * through pi's compaction code (kept in lib/pi-harness since pi 1.0) and a pi-ai
 * provider bridge, a path the upgrade changed: requests now travel as transcripts.
 */
import type { AgentMessage } from '@earendil-works/pi-agent-core';
import { describe, expect, it } from 'vitest';
import { summarizeRevealed } from '@/lib/chat/pi/history-summary';
import { createAgentCompactionRuntime } from '@/lib/server/agent-runtime/compaction';
import { assistantMessage, scriptedStreamFn } from '@/lib/agent/debug/replay';
import { createMemoryTraceSink, traceStreamFn, type ModelCallEvent } from '@/lib/agent/debug/trace';

function turns(count: number, size: number): AgentMessage[] {
  const out: AgentMessage[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      role: 'user',
      content: `Question ${i}: ${'why does the slope change? '.repeat(size)}`,
      timestamp: i * 2,
    });
    out.push(
      assistantMessage({
        text: `Answer ${i}: ${'because the rate of change depends on x. '.repeat(size)}`,
      }),
    );
  }
  return out;
}

function traced(replies: string[]) {
  const sink = createMemoryTraceSink();
  const streamFn = traceStreamFn(
    scriptedStreamFn(replies.map((text) => assistantMessage({ text }))),
    { source: 'summary', sink },
  );
  const calls = () =>
    sink.events.filter((event): event is ModelCallEvent => event.type === 'model_call');
  return { streamFn, calls };
}

describe('classroom summary (Director compaction)', () => {
  it('asks the model with pi’s summarization prompt and returns its summary', async () => {
    const { streamFn, calls } = traced([
      '## Goal\nLearn derivatives.\n## Progress\nSlopes covered.',
    ]);
    const summary = await summarizeRevealed(
      streamFn,
      64_000,
      turns(3, 2),
      undefined,
      new AbortController().signal,
    );
    expect(summary).toContain('Learn derivatives');
    expect(calls()).toHaveLength(1);
    // The summarizer's own system prompt reached the model (a transcript system message).
    expect(calls()[0]!.request.systemPrompt.chars).toBeGreaterThan(50);
    expect(calls()[0]!.request.messages.user).toBe(1);
  });

  it('fails on an empty summary instead of keeping it', async () => {
    const { streamFn } = traced(['   ']);
    await expect(
      summarizeRevealed(streamFn, 64_000, turns(2, 1), undefined, new AbortController().signal),
    ).rejects.toThrow('Empty classroom summary');
  });
});

describe('agent runtime compaction', () => {
  it('compacts a history that outgrows the window into a summary plus the recent turns', async () => {
    const { streamFn, calls } = traced(
      Array.from({ length: 8 }, () => 'Summary: slopes and rates covered.'),
    );
    const runtime = createAgentCompactionRuntime({
      streamFn,
      contextWindow: 600,
      reservedOutputTokens: 200,
      settings: { enabled: true, reserveTokens: 120, keepRecentTokens: 120 },
    });
    try {
      const history = turns(5, 6);
      const view = await runtime.transformContext(history);
      expect(calls().length).toBeGreaterThan(0);
      expect(view.length).toBeLessThan(history.length);
      expect(JSON.stringify(view)).toContain('slopes and rates covered');
      expect(runtime.getTrace().triggerCount).toBeGreaterThan(0);
    } finally {
      runtime.dispose();
    }
  });
});
