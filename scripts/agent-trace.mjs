#!/usr/bin/env node
// Read the agent debug traces that OPENMAIC_AGENT_TRACE records (see lib/agent/debug/README.md).
//
//   pnpm agent:trace list [dir]            every trace: source, calls, tokens, time, errors
//   pnpm agent:trace show <file> [traceId] one trace as a timeline of model and tool calls
//   pnpm agent:trace html <file|dir> [out] a single-file HTML viewer (opens offline)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

const DEFAULT_DIR = join(process.cwd(), 'data', 'agent-traces');

function parse(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const event = JSON.parse(line);
      if (event?.type === 'trace_start' || event?.type === 'model_call') out.push(event);
    } catch {
      // a torn last line
    }
  }
  return out;
}

function files(target) {
  if (!existsSync(target)) return [];
  if (statSync(target).isFile()) return [target];
  return readdirSync(target, { recursive: true })
    .map((name) => join(target, String(name)))
    .filter((path) => path.endsWith('.jsonl') && statSync(path).isFile())
    .sort();
}

/** Group events into traces: { traceId, source, label, startedAt, calls[] }. */
function traces(events, file) {
  const byId = new Map();
  for (const event of events) {
    let trace = byId.get(event.traceId);
    if (!trace) {
      trace = { traceId: event.traceId, source: '?', calls: [], file };
      byId.set(event.traceId, trace);
    }
    if (event.type === 'trace_start') Object.assign(trace, event);
    else trace.calls.push(event);
  }
  for (const trace of byId.values()) trace.calls.sort((a, b) => a.index - b.index);
  return [...byId.values()];
}

function totals(trace) {
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let ms = 0;
  let errors = 0;
  let tools = 0;
  for (const call of trace.calls) {
    const usage = call.response.usage ?? {};
    input += usage.input ?? 0;
    output += usage.output ?? 0;
    cacheRead += usage.cacheRead ?? 0;
    ms += call.timing.durationMs ?? 0;
    if (call.response.stopReason === 'error' || call.response.stopReason === 'aborted') errors++;
    tools += call.response.toolCalls.length;
  }
  return { input, output, cacheRead, ms, errors, tools };
}

const pad = (value, width) => String(value).padEnd(width);
const num = (value) => Number(value).toLocaleString('en-US');
const oneLine = (text, max = 90) => {
  const flat = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

function list(target) {
  const rows = files(target).flatMap((file) => traces(parse(readFileSync(file, 'utf8')), file));
  if (!rows.length) {
    console.log(
      `No traces in ${target}. Start Poet with OPENMAIC_AGENT_TRACE=1 to record them.`,
    );
    return;
  }
  console.log(
    `${pad('started', 25)}${pad('source', 26)}${pad('calls', 7)}${pad('tools', 7)}${pad('in tok', 10)}${pad('out tok', 10)}${pad('ms', 9)}errors  file`,
  );
  for (const trace of rows) {
    const t = totals(trace);
    console.log(
      `${pad(trace.startedAt ?? '', 25)}${pad(trace.source, 26)}${pad(trace.calls.length, 7)}${pad(t.tools, 7)}${pad(num(t.input), 10)}${pad(num(t.output), 10)}${pad(num(t.ms), 9)}${pad(t.errors, 8)}${trace.file}`,
    );
  }
}

function show(file, traceId) {
  const all = traces(parse(readFileSync(file, 'utf8')), file);
  const trace = traceId ? all.find((item) => item.traceId === traceId) : all[0];
  if (!trace) throw new Error(`No trace ${traceId ?? ''} in ${file}`);
  const t = totals(trace);
  console.log(`${trace.source}  trace ${trace.traceId}${trace.label ? `  (${trace.label})` : ''}`);
  console.log(
    `${trace.calls.length} model calls, ${t.tools} tool calls, ${num(t.input)} input / ${num(t.output)} output tokens (${num(t.cacheRead)} from cache), ${num(t.ms)} ms in the model\n`,
  );
  for (const call of trace.calls) {
    const { request: req, response: res, timing } = call;
    for (const result of req.toolResults) {
      console.log(
        `   ↳ ${result.isError ? '✗' : '✓'} ${result.toolName}${result.durationMs === undefined ? '' : ` ${num(result.durationMs)} ms`}  ${oneLine(result.preview, 70)}`,
      );
    }
    const usage = res.usage ?? {};
    console.log(
      `#${call.index}  ${res.stopReason}  ${num(timing.durationMs)} ms${timing.firstDeltaMs === undefined ? '' : ` (first token ${num(timing.firstDeltaMs)} ms)`}  ${num(usage.input ?? 0)}→${num(usage.output ?? 0)} tok  prompt ${num(req.systemPrompt.chars)} chars [${req.systemPrompt.sha256}]  ${req.messages.total} msgs  ${req.tools.length} tools`,
    );
    if (req.lastUser && call.index === 0) console.log(`    user: ${oneLine(req.lastUser)}`);
    if (res.thinkingChars) console.log(`    thinking: ${num(res.thinkingChars)} chars`);
    if (res.text) console.log(`    text: ${oneLine(res.text)}`);
    for (const toolCall of res.toolCalls) {
      console.log(`    → ${toolCall.name}(${oneLine(JSON.stringify(toolCall.arguments), 80)})`);
    }
    if (res.errorMessage) console.log(`    error: ${oneLine(res.errorMessage, 140)}`);
  }
}

function html(target, out) {
  const rows = files(target).flatMap((file) =>
    traces(parse(readFileSync(file, 'utf8')), basename(file)),
  );
  const data = JSON.stringify(rows).replace(/</g, '\\u003c');
  const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Poet agent traces</title>
<style>
:root{color-scheme:light dark;--line:#8884;--muted:#888}
body{font:14px/1.45 system-ui,sans-serif;margin:24px;max-width:1200px}
h1{font-size:20px;margin:0 0 4px} .muted{color:var(--muted)}
select,input{font:inherit;padding:4px 6px}
table{border-collapse:collapse;width:100%;margin-top:12px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
tr.call{cursor:pointer} tr.call:hover{background:#8881}
.err{color:#d33} .ok{color:#2a2} code,pre{font:12px/1.4 ui-monospace,monospace}
pre{white-space:pre-wrap;word-break:break-word;background:#8881;padding:8px;border-radius:6px;max-height:420px;overflow:auto}
.bar{height:6px;background:#69f;border-radius:3px;min-width:2px}
.tool{padding-left:18px}
</style></head><body>
<h1>Agent traces</h1>
<div class="muted">Each row is one model call. Click a row for the full request summary and the reply. Tool rows show what the tools returned before the next call.</div>
<p><label>Trace <select id="pick"></select></label> <input id="filter" placeholder="filter text"></p>
<div id="summary"></div>
<table><thead><tr><th>#</th><th>stop</th><th>time</th><th></th><th>tokens in → out</th><th>reply</th></tr></thead><tbody id="rows"></tbody></table>
<script>
const traces = ${data};
const pick = document.getElementById('pick'), rows = document.getElementById('rows'), filter = document.getElementById('filter');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
traces.forEach((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = (t.startedAt || '') + '  ' + t.source + '  ' + t.traceId + (t.label ? '  ' + t.label : '') + '  (' + t.calls.length + ' calls)'; pick.append(o); });
function render() {
  const t = traces[pick.value]; if (!t) { rows.innerHTML = '<tr><td colspan=6>No traces.</td></tr>'; return; }
  const q = filter.value.toLowerCase();
  const max = Math.max(1, ...t.calls.map((c) => c.timing.durationMs || 0));
  let tin = 0, tout = 0, ms = 0;
  rows.innerHTML = '';
  for (const c of t.calls) {
    const r = c.response, u = r.usage || {};
    tin += u.input || 0; tout += u.output || 0; ms += c.timing.durationMs || 0;
    const blob = JSON.stringify(c).toLowerCase();
    if (q && !blob.includes(q)) continue;
    for (const tr of c.request.toolResults) rows.insertAdjacentHTML('beforeend', '<tr><td></td><td class="' + (tr.isError ? 'err' : 'ok') + '">' + (tr.isError ? 'tool error' : 'tool ok') + '</td><td>' + (tr.durationMs ?? '') + (tr.durationMs !== undefined ? ' ms' : '') + '</td><td></td><td></td><td class="tool"><b>' + esc(tr.toolName) + '</b> ' + esc(tr.preview.slice(0, 200)) + '</td></tr>');
    const reply = (r.text ? esc(r.text.slice(0, 200)) : '') + r.toolCalls.map((tc) => '<div>→ <b>' + esc(tc.name) + '</b> <code>' + esc(JSON.stringify(tc.arguments).slice(0, 160)) + '</code></div>').join('') + (r.errorMessage ? '<div class="err">' + esc(r.errorMessage) + '</div>' : '');
    const tr = document.createElement('tr'); tr.className = 'call';
    tr.innerHTML = '<td>' + c.index + '</td><td class="' + (r.stopReason === 'error' || r.stopReason === 'aborted' ? 'err' : '') + '">' + r.stopReason + '</td><td>' + c.timing.durationMs + ' ms' + (c.timing.firstDeltaMs !== undefined ? '<div class="muted">first ' + c.timing.firstDeltaMs + ' ms</div>' : '') + '</td><td style="width:120px"><div class="bar" style="width:' + (100 * (c.timing.durationMs || 0) / max) + '%"></div></td><td>' + (u.input || 0) + ' → ' + (u.output || 0) + (u.cacheRead ? '<div class="muted">' + u.cacheRead + ' cached</div>' : '') + '</td><td>' + reply + '</td>';
    const detail = document.createElement('tr'); detail.hidden = true;
    detail.innerHTML = '<td></td><td colspan=5><b>Request</b><pre>' + esc(JSON.stringify(c.request, null, 2)) + '</pre><b>Reply message</b><pre>' + esc(JSON.stringify(c.message, null, 2)) + '</pre></td>';
    tr.onclick = () => { detail.hidden = !detail.hidden; };
    rows.append(tr, detail);
  }
  document.getElementById('summary').innerHTML = '<b>' + esc(t.source) + '</b> · ' + t.calls.length + ' model calls · ' + tin + ' input / ' + tout + ' output tokens · ' + ms + ' ms in the model · <span class="muted">' + esc(t.file) + '</span>';
}
pick.onchange = render; filter.oninput = render; render();
</script></body></html>`;
  writeFileSync(out, page);
  console.log(`Wrote ${out} (${rows.length} traces)`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === 'list') list(resolve(args[0] ?? DEFAULT_DIR));
  else if (command === 'show' && args[0]) show(resolve(args[0]), args[1]);
  else if (command === 'html')
    html(resolve(args[0] ?? DEFAULT_DIR), resolve(args[1] ?? 'agent-traces.html'));
  else {
    console.log(
      'Usage: pnpm agent:trace list [dir] | show <file> [traceId] | html <file|dir> [out.html]',
    );
    process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
