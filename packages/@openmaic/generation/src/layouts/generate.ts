/**
 * Slide generation from ready-made layouts: one model call returns a layout
 * spec, the code checks it and lays it out, and a second call fixes what the
 * check found. Returns null when the spec still doesn't work, so the caller
 * can fall back to free-form slide generation.
 */
import katex from 'katex';
import type { SceneOutline } from '../outline-types.js';
import { safeKatexOptions } from '@openmaic/dsl';
import { parseJsonResponse } from '../json-repair.js';
import { noopGenerationLogger, type GenerationLogger } from '../logger.js';
import type { AICallFn } from '../pipeline-types.js';
import { buildPrompt, PROMPT_IDS } from '../prompts/index.js';
import type { GeneratedSlideContent } from '../scene-types.js';
import { compileLayout, layoutProblems, type LayoutSpec } from './layouts.js';
import { slideTheme, type SlideTheme } from './theme.js';

export interface LayoutSlideOptions {
  teacherContext?: string;
  languageDirective?: string;
  theme?: SlideTheme['name'];
  logger?: GenerationLogger;
}

/** LaTeX that KaTeX can't read, as problems. */
function latexProblems(spec: LayoutSpec): string[] {
  const formulas: Array<[string, string]> = [];
  if (spec.layout === 'comparison')
    spec.panels.forEach(
      (p, i) => p.formula && formulas.push([`panel ${i + 1} formula`, p.formula]),
    );
  if (
    spec.layout === 'figure-focus' ||
    spec.layout === 'key-points' ||
    spec.layout === 'code-focus'
  )
    spec.points.forEach(
      (p, i) => p.formula && formulas.push([`point ${i + 1} formula`, p.formula]),
    );
  if (spec.layout === 'steps')
    spec.steps.forEach((p, i) => p.formula && formulas.push([`step ${i + 1} formula`, p.formula]));
  if (spec.layout === 'definition' && spec.formula) formulas.push(['the formula', spec.formula]);
  const problems: string[] = [];
  for (const [where, source] of formulas) {
    if (looksLikeCode(source)) {
      problems.push(
        `${where} is code, not math: move it to a "code" field (or into the text in backticks) and set "language"`,
      );
      continue;
    }
    try {
      katex.renderToString(
        source,
        safeKatexOptions({ throwOnError: true, displayMode: true, output: 'html' }),
      );
    } catch (error) {
      problems.push(
        `${where} is not valid LaTeX: ${error instanceof Error ? error.message.slice(0, 120) : 'parse error'}`,
      );
    }
  }
  return problems;
}

/**
 * A "formula" that is really code or program output (`True and False`,
 * `x == 3`, `print("hi")`), which KaTeX would set in a serif math font.
 */
export function looksLikeCode(source: string): boolean {
  const bare = source.replace(/\\text\{[^}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ');
  return (
    /==|!=|\*\*|&&|\|\||["`]/.test(bare) ||
    /\b(?:True|False|None|null|true|false|print|def|return|elif|lambda|var|let|const|function)\b/.test(
      bare,
    ) ||
    /\b(?:and|or|not|is|in)\b/.test(bare) ||
    /[A-Za-z_]\w*\([^)]*\)\s*:/.test(bare)
  );
}

/** Texts must not carry LaTeX: the text boxes can't render it. */
function textProblems(spec: unknown): string[] {
  const problems: string[] = [];
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'string') {
      if (
        !/(?:formula|code)$/.test(path) &&
        /\\(?:frac|lim|sqrt|int|sum|to|infty|cdot|left|right)\b/.test(value)
      ) {
        problems.push(
          `${path} has LaTeX in plain text: move the math to a "formula" field or write it in words`,
        );
      }
      return;
    }
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, `${path} ${i + 1}`));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value))
        if (k !== 'figure' && k !== 'notes') walk(v, path ? `${path} ${k}` : k);
    }
  };
  walk(spec, '');
  return problems;
}

/** Everything wrong with a spec, from its shape to what doesn't fit. */
export function checkLayoutSpec(
  spec: unknown,
  theme: SlideTheme,
): {
  problems: string[];
  compiled?: ReturnType<typeof compileLayout>;
} {
  const shape = layoutProblems(spec);
  if (shape.length) return { problems: shape };
  const typed = spec as LayoutSpec;
  const early = [...textProblems(typed), ...latexProblems(typed)];
  const compiled = compileLayout(typed, theme);
  return { problems: [...early, ...compiled.problems], compiled };
}

/** KaTeX HTML for the slide's latex elements, as the free-form path does. */
function renderLatex(content: GeneratedSlideContent): GeneratedSlideContent {
  for (const el of content.elements) {
    if (el.type === 'latex') {
      el.html = katex.renderToString(
        el.latex,
        safeKatexOptions({ throwOnError: false, displayMode: true, output: 'html' }),
      );
    }
  }
  return content;
}

export async function generateLayoutSlide(
  outline: SceneOutline,
  aiCall: AICallFn,
  options: LayoutSlideOptions = {},
): Promise<GeneratedSlideContent | null> {
  const log = options.logger ?? noopGenerationLogger;
  const theme = slideTheme(options.theme);
  const prompt = buildPrompt(PROMPT_IDS.SLIDE_LAYOUT, {
    title: outline.title,
    description: outline.description,
    keyPoints: (outline.keyPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n'),
    design: outline.design?.trim() || '',
    teacherContext: options.teacherContext ?? '',
    languageDirective: options.languageDirective ?? '',
  });
  if (!prompt) return null;

  let userPrompt = prompt.user;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await aiCall(prompt.system, userPrompt);
    const spec = parseJsonResponse<LayoutSpec & { notes?: string }>(response);
    const { problems, compiled } = spec
      ? checkLayoutSpec(spec, theme)
      : { problems: ['the reply was not JSON'], compiled: undefined };
    if (compiled && problems.length === 0 && spec) {
      log.debug(
        `Layout slide "${outline.title}": ${spec.layout}, ${compiled.elements.length} elements`,
      );
      return renderLatex({
        elements: compiled.elements,
        background: compiled.background,
        remark:
          typeof spec.notes === 'string' && spec.notes.trim() ? spec.notes : outline.description,
      });
    }
    log.warn(`Layout slide "${outline.title}" attempt ${attempt + 1}: ${problems.join('; ')}`);
    userPrompt =
      `${prompt.user}\n\n## Fix these problems\n\nYour last reply was:\n${response.slice(0, 6000)}\n\n` +
      `The code found:\n${problems.map((p) => `- ${p}`).join('\n')}\n\nReply with the whole corrected JSON.`;
  }
  return null;
}
