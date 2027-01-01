# Agent debug suite

OpenMAIC's agents run on [Pi](https://github.com/earendil-works/pi) (`@earendil-works/pi-agent-core` and `pi-ai`, 1.12):

| Agent | Where | Trace source |
| --- | --- | --- |
| Workbench agent and project-lesson tutor | `lib/server/agent-runtime/runner.ts` | `agent-runtime` |
| Project-lesson context summary | `runner.ts` → `pbl-v3/context-projection.ts` | `pbl-context-compaction` |
| Classroom Director | `lib/chat/pi/director-loop.ts` | `pi-chat-director` |
| Classroom child agents (teacher, classmates) | `lib/chat/pi/tools/call-agent.ts` | `pi-chat-child`, `pi-chat-native-child` |
| Classroom history summary | `lib/server/native-chat/revealed-history.ts` | `pi-chat-director` (same source as the Director) |

All of them reach the model through `createCallLlmStreamFn` (`lib/agent/runtime/stream-fn.ts`), which is where tracing and replay plug in.

## Record a trace

```bash
OPENMAIC_AGENT_TRACE=1 pnpm dev          # writes data/agent-traces/<day>/<source>-<id>.jsonl
OPENMAIC_AGENT_TRACE=/tmp/traces pnpm dev # or any directory
```

One line per model call: the system prompt (size and hash), message counts, tool names, the tool results returned since the previous call (with Pi's `durationMs`), the reply (text, thinking size, tool calls with arguments, stop reason, error), token usage, time to first token and total time, and the full assistant message. Traces contain prompts and learner text, so keep them on your machine.

## Look at traces

```bash
pnpm agent:trace list                     # every trace: source, calls, tool calls, tokens, time, errors
pnpm agent:trace show <file> [traceId]    # one trace as a timeline
pnpm agent:trace html [file|dir] [out]    # agent-traces.html, a self-contained viewer
```

## Replay a session

```bash
OPENMAIC_AGENT_REPLAY=<trace.jsonl> pnpm dev
```

Each connector of a source is answered from the next unused trace of that source in the file, in order, without calling the model. When a request differs from the recorded one (another system prompt, other tools, another number of messages) a warning is logged, which is how a prompt or tool change shows up.

In code: `createReplayStreamFn(events)`, `loadTrace(path)`, `scriptedStreamFn([assistantMessage({...})])` from `lib/agent/debug/replay.ts`, and `traceStreamFn(streamFn, { source, sink })` with `createMemoryTraceSink()` from `trace.ts`.

## Tests

```bash
pnpm test:agents                          # tests/agent-debug, no keys or network
UPDATE_AGENT_FIXTURES=1 pnpm test:agents  # record the fixtures again
```

- `workbench-agent.test.ts`: the workbench tool loop replayed from a recording; drift detection; system prompt and tools on every request at the AI SDK boundary; Pi system messages kept away from OpenMAIC listeners and stored history.
- `summarizers.test.ts`: the classroom summary and the agent-runtime compaction.
- `trace-tools.test.ts`: the recorder, file sink, replay, `OPENMAIC_AGENT_REPLAY`, and the viewer.

A trace recorded from a real run can be copied into `tests/agent-debug/fixtures/` and replayed the same way.
