/**
 * The small Markdown subset quiz text may use: paragraphs, line breaks,
 * fenced code blocks, `inline code` and **bold**. Math (`$...$`, `\(...\)`,
 * `$$...$$`) is left in the text runs for `renderQuizMathText`; code never
 * goes through the math reader, so `x = 2 * y` inside backticks stays code.
 *
 * Kept deliberately small (no HTML, links, lists or headings): a question is
 * a few sentences, sometimes with a snippet, and every run is rendered as
 * text by React, never as HTML.
 */

export type QuizInline =
  | { type: 'text'; value: string; bold?: boolean }
  | { type: 'code'; value: string }
  | { type: 'break' };

export type QuizBlock =
  | { type: 'paragraph'; inlines: QuizInline[] }
  | { type: 'code'; language: string; code: string };

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^\n]*$/;

/** Split quiz text into paragraphs and fenced code blocks. */
export function parseQuizRichText(source: string): QuizBlock[] {
  const text = source.replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const blocks: QuizBlock[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    // Trim blank lines at the ends; keep single newlines as line breaks.
    while (paragraph.length && !paragraph[0].trim()) paragraph.shift();
    while (paragraph.length && !paragraph[paragraph.length - 1].trim()) paragraph.pop();
    if (paragraph.length) blocks.push({ type: 'paragraph', inlines: parseInlines(paragraph) });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = FENCE_RE.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      let j = i + 1;
      let closed = false;
      for (; j < lines.length; j += 1) {
        if (lines[j].trim().startsWith(marker[0].repeat(marker.length))) {
          closed = true;
          break;
        }
        body.push(lines[j]);
      }
      if (closed || body.length > 0) {
        flushParagraph();
        blocks.push({ type: 'code', language: fence[2].toLowerCase(), code: dedent(body) });
        i = closed ? j : lines.length;
        continue;
      }
    }
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    paragraph.push(line);
  }
  flushParagraph();
  return blocks;
}

/** Whether the text uses anything beyond plain sentences and math. */
export function hasQuizRichText(source: string): boolean {
  return /`|\n|\*\*/.test(source);
}

function parseInlines(lines: string[]): QuizInline[] {
  const out: QuizInline[] = [];
  lines.forEach((line, index) => {
    if (index > 0) out.push({ type: 'break' });
    out.push(...parseLine(line));
  });
  return out;
}

function parseLine(line: string): QuizInline[] {
  const out: QuizInline[] = [];
  let rest = line;
  while (rest.length) {
    const tick = rest.indexOf('`');
    if (tick === -1) {
      out.push(...parseBold(rest));
      break;
    }
    // A run of n backticks closes on the next run of exactly n.
    let n = 1;
    while (rest[tick + n] === '`') n += 1;
    const marker = '`'.repeat(n);
    const close = findClosingTicks(rest, tick + n, n);
    if (close === -1) {
      out.push(...parseBold(rest.slice(0, tick + n)));
      rest = rest.slice(tick + n);
      continue;
    }
    if (tick > 0) out.push(...parseBold(rest.slice(0, tick)));
    let code = rest.slice(tick + n, close);
    if (code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
    out.push({ type: 'code', value: code });
    rest = rest.slice(close + marker.length);
  }
  return mergeText(out);
}

function findClosingTicks(s: string, from: number, n: number): number {
  for (let i = from; i < s.length; i += 1) {
    if (s[i] !== '`') continue;
    let m = 0;
    while (s[i + m] === '`') m += 1;
    if (m === n) return i;
    i += m - 1;
  }
  return -1;
}

function parseBold(s: string): QuizInline[] {
  const out: QuizInline[] = [];
  const re = /\*\*(?=\S)([^*]+?)\*\*/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index! > last) out.push({ type: 'text', value: s.slice(last, m.index) });
    out.push({ type: 'text', value: m[1], bold: true });
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push({ type: 'text', value: s.slice(last) });
  return out;
}

function mergeText(items: QuizInline[]): QuizInline[] {
  const out: QuizInline[] = [];
  for (const item of items) {
    const prev = out[out.length - 1];
    if (item.type === 'text' && prev?.type === 'text' && !!prev.bold === !!item.bold) {
      out[out.length - 1] = { ...prev, value: prev.value + item.value };
    } else if (item.type !== 'text' || item.value) {
      out.push(item);
    }
  }
  return out;
}

function dedent(lines: string[]): string {
  const indents = lines.filter((l) => l.trim()).map((l) => /^[ \t]*/.exec(l)![0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines
    .map((l) => l.slice(cut))
    .join('\n')
    .replace(/\s+$/, '');
}
