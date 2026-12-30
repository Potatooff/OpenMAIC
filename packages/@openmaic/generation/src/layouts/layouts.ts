/**
 * Ready-made slide layouts. A scene fills one in with words, formulas and
 * figures, and the layout places everything: the model never chooses a pixel.
 *
 * The layouts follow one quality bar (the "a limit is the height both sides
 * head toward" slide): one idea in the title, said as a sentence; a subtitle
 * that tells the learner what to look at; two meaning colors at most; panels
 * that share the same parts in the same places; numbers beside a picture so a
 * claim can be checked; empty space, no bullet walls.
 *
 * Layouts work for any subject. Figures are optional everywhere: a history
 * comparison is the same `comparison` layout with text panels.
 */
import type { PPTElement, SlideBackground } from '@openmaic/dsl';
import {
  code as codeElement,
  codeColumns,
  codeHeight,
  codeLines,
  icon as iconElement,
  latex,
  lineCount,
  panel,
  plainText,
  text,
  type Box,
} from './elements.js';
import { drawFigure, figureProblems, type Figure } from './figures.js';
import { isSlideIconName, SLIDE_ICONS } from './icons.js';
import type { SlideTheme } from './theme.js';

export const CANVAS = { width: 1000, height: 562.5 };
// The template's margin and column gap. Set from the theme at the start of
// each (synchronous) compileLayout call, so every helper below reads the
// spacing of the slide being laid out.
let PAD = 56;
let GAP = 24;

export interface Panel {
  heading: string;
  /** An icon from the vetted set, shown before the heading. */
  icon?: string;
  /** One LaTeX line, such as `f(x) = \\frac{x^2-1}{x-1}`. */
  formula?: string;
  /** A short code snippet (a few lines), shown in a code window. */
  code?: string;
  text?: string;
  figure?: Figure;
}

export interface Step {
  text: string;
  formula?: string;
  code?: string;
}

export interface Point {
  heading?: string;
  icon?: string;
  text: string;
  formula?: string;
  code?: string;
}

interface Header {
  title: string;
  /** What to look for. `{left:word}` and `{right:word}` color the words. */
  subtitle?: string;
  /** One closing line in the accent color: the thing to remember. */
  takeaway?: string;
  /** The language of the slide's code (`python`, `javascript`, ...), for highlighting. */
  language?: string;
}

export type LayoutSpec =
  | (Header & { layout: 'comparison'; panels: Panel[] })
  | (Header & { layout: 'figure-focus'; figure: Figure; points: Point[] })
  | (Header & { layout: 'steps'; steps: Step[]; figure?: Figure })
  | (Header & { layout: 'key-points'; points: Point[] })
  | (Header & { layout: 'code-focus'; code: string; points: Point[] })
  | (Header & {
      layout: 'definition';
      term: string;
      definition: string;
      formula?: string;
      code?: string;
      example?: string;
      figure?: Figure;
    });

export const LAYOUT_NAMES = [
  'comparison',
  'figure-focus',
  'steps',
  'key-points',
  'definition',
  'code-focus',
] as const;

export interface CompiledSlide {
  elements: PPTElement[];
  background: SlideBackground;
  /** What doesn't fit or doesn't read, in words the model can fix. Empty when the slide is good. */
  problems: string[];
}

const str = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** Problems with a spec's shape, before any measuring. */
export function layoutProblems(spec: unknown): string[] {
  const s = spec as Partial<LayoutSpec> & Record<string, unknown>;
  if (!s || typeof s !== 'object') return ['the slide must be a JSON object'];
  const problems: string[] = [];
  if (!LAYOUT_NAMES.includes(s.layout as never)) {
    return [`"layout" must be one of ${LAYOUT_NAMES.join(', ')}`];
  }
  if (!str(s.title)) problems.push('"title" is required');
  const figure = (where: string, f: unknown) => {
    for (const p of figureProblems(f)) problems.push(`${where}: ${p}`);
  };
  const list = (name: string, min: number, max: number) => {
    const v = s[name];
    if (!Array.isArray(v) || v.length < min || v.length > max) {
      problems.push(`"${name}" must hold ${min} to ${max} items`);
      return [] as Array<Record<string, unknown>>;
    }
    return v as Array<Record<string, unknown>>;
  };
  const checkIcons = (items: unknown, label: string) => {
    if (!Array.isArray(items)) return;
    items.forEach((item, i) => {
      const name = (item as { icon?: unknown } | null)?.icon;
      if (name !== undefined && !isSlideIconName(name)) {
        problems.push(
          `${label} ${i + 1} icon ${JSON.stringify(name)} is not in the icon list: pick one from the list or leave it out`,
        );
      }
    });
  };
  checkIcons(s.panels, 'panel');
  checkIcons(s.points, 'point');
  switch (s.layout) {
    case 'comparison':
      list('panels', 2, 4).forEach((p, i) => {
        if (!str(p.heading)) problems.push(`panel ${i + 1} needs a "heading"`);
        if (p.figure !== undefined) figure(`panel ${i + 1} figure`, p.figure);
        if (!p.figure && !str(p.text) && !str(p.code))
          problems.push(`panel ${i + 1} needs a "figure", "code" or "text"`);
      });
      break;
    case 'figure-focus':
      figure('figure', s.figure);
      list('points', 1, 3).forEach((p, i) => {
        if (!str(p.text)) problems.push(`point ${i + 1} needs "text"`);
      });
      break;
    case 'steps':
      list('steps', 2, 5).forEach((p, i) => {
        if (!str(p.text)) problems.push(`step ${i + 1} needs "text"`);
      });
      if (s.figure !== undefined) figure('figure', s.figure);
      break;
    case 'key-points':
      list('points', 2, 4).forEach((p, i) => {
        if (!str(p.text)) problems.push(`point ${i + 1} needs "text"`);
      });
      break;
    case 'code-focus':
      if (!str(s.code)) problems.push('"code" is required');
      list('points', 1, 3).forEach((p, i) => {
        if (!str(p.text)) problems.push(`point ${i + 1} needs "text"`);
      });
      break;
    case 'definition':
      if (!str(s.term)) problems.push('"term" is required');
      if (!str(s.definition)) problems.push('"definition" is required');
      if (s.figure !== undefined) figure('figure', s.figure);
      break;
  }
  return problems;
}

/** A text block that must fit in `maxLines`, or a problem saying how much to cut. */
class Builder {
  readonly elements: PPTElement[] = [];
  readonly problems: string[] = [];
  constructor(readonly theme: SlideTheme) {}

  text(
    label: string,
    content: string,
    at: { left: number; top: number; width: number },
    o: {
      fontSize: number;
      color: string;
      bold?: boolean;
      maxLines: number;
      align?: 'left' | 'center' | 'right';
      name?: string;
      textType?: 'title' | 'subtitle' | 'content' | 'itemTitle';
      font?: string;
    },
  ): number {
    const plain = plainText(content);
    const lines = lineCount(plain, o.fontSize, at.width, o.bold);
    if (lines > o.maxLines) {
      const keep = Math.floor((plain.length * o.maxLines) / lines);
      this.problems.push(
        `${label} takes ${lines} lines but has room for ${o.maxLines}: cut it to about ${keep} characters`,
      );
    }
    const el = text(content, at, { ...o, lines: Math.min(lines, o.maxLines) }, this.theme);
    this.elements.push(el);
    return el.top + el.height;
  }

  formula(source: string, box: Box, color: string, name?: string): number {
    this.elements.push(latex(source, box, color, 'left', name));
    return box.top + box.height;
  }

  /**
   * A code window `maxLines` tall at most. Code that runs longer, or a line
   * wider than the window, is a problem to fix rather than something to
   * scroll: a learner should see the whole snippet at once.
   */
  code(
    label: string,
    source: string,
    language: string,
    at: { left: number; top: number; width: number },
    o: { fontSize: number; maxLines: number; name?: string; lineNumbers?: boolean },
  ): number {
    // Line numbers help only when a program is long enough to talk about by line.
    const lineNumbers = o.lineNumbers ?? false;
    const lines = codeLines(source);
    if (lines.length > o.maxLines) {
      this.problems.push(
        `${label} has ${lines.length} lines but has room for ${o.maxLines}: cut it to ${o.maxLines} lines`,
      );
    }
    const columns = codeColumns(at.width, o.fontSize, lineNumbers);
    const wide = lines.findIndex((l) => l.length > columns);
    if (wide !== -1) {
      this.problems.push(
        `line ${wide + 1} of ${label} is ${lines[wide].length} characters but the window shows ${columns}: shorten it or break it over two lines`,
      );
    }
    const shown = Math.min(lines.length, o.maxLines);
    const height = codeHeight(shown, o.fontSize);
    this.elements.push(
      codeElement(
        source,
        language,
        { ...at, height },
        { fontSize: o.fontSize, name: o.name, lineNumbers },
      ),
    );
    return at.top + height;
  }

  /** Draws a vetted icon; returns the room it takes on the line (0 when there is none). */
  icon(name: string | undefined, at: { left: number; top: number }, size: number, label: string) {
    if (!isSlideIconName(name)) return 0;
    this.elements.push(iconElement(SLIDE_ICONS[name].path, at, size, this.theme.icon, label));
    return size + 10;
  }

  figure(fig: Figure, box: Box, name: string) {
    for (const el of drawFigure(fig, box, this.theme)) {
      if (!el.name) el.name = name;
      this.elements.push(el);
    }
  }
}

/** Title and subtitle; returns where the body starts. */
function header(b: Builder, s: Header): number {
  const width = CANVAS.width - 2 * PAD;
  let y = b.text(
    'the title',
    s.title,
    { left: PAD - 10, top: 30, width: width + 20 },
    {
      fontSize: b.theme.titleSize,
      color: b.theme.title,
      bold: true,
      maxLines: 2,
      name: 'title',
      textType: 'title',
      font: b.theme.titleFont,
    },
  );
  if (s.subtitle) {
    y = b.text(
      'the subtitle',
      s.subtitle,
      { left: PAD - 10, top: y - 12, width: width + 20 },
      {
        fontSize: 17,
        color: b.theme.text,
        maxLines: 2,
        name: 'subtitle',
        textType: 'subtitle',
      },
    );
  }
  return y + 12;
}

const TAKEAWAY_ROOM = 64;

/** The lowest y the body may use, leaving room for the takeaway. */
function bodyBottom(s: Header): number {
  return CANVAS.height - (s.takeaway ? TAKEAWAY_ROOM + 6 : 28);
}

/** The takeaway line, just under the body, so it reads as the body's conclusion. */
function takeaway(b: Builder, s: Header, contentBottom: number) {
  if (!s.takeaway) return;
  const top = Math.min(contentBottom + 14, CANVAS.height - TAKEAWAY_ROOM);
  b.text(
    'the takeaway',
    s.takeaway,
    { left: PAD - 10, top, width: CANVAS.width - 2 * PAD + 20 },
    {
      fontSize: 18,
      color: b.theme.accent,
      bold: true,
      maxLines: 1,
      name: 'takeaway',
    },
  );
}

function columns(n: number, left = PAD, right = CANVAS.width - PAD, gap = GAP) {
  const w = (right - left - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ left: left + i * (w + gap), width: w }));
}

function compileComparison(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'comparison' }>,
  top: number,
  bottom: number,
): number {
  const cols = columns(s.panels.length);
  const anyFigure = s.panels.some((p) => p.figure);
  // Text-only panels sit on cards; with figures, empty space does the work.
  const cardPad = anyFigure ? 0 : 18;
  const captionLines = s.panels.length >= 4 ? 4 : 3;
  const headingSize = s.panels.length >= 4 ? 17 : 20;
  // Room under the figures for the tallest caption: heading, formula, text.
  const anyFormula = s.panels.some((p) => p.formula);
  const anyText = s.panels.some((p) => p.text);
  const codeRows = Math.max(0, ...s.panels.map((p) => (p.code ? codeLines(p.code).length : 0)));
  const panelCodeSize = s.panels.length >= 4 ? 12 : 13;
  const captionBlock =
    6 +
    (textBlock(headingSize, 1) - 6) +
    (anyFormula ? 36 : 0) +
    (codeRows ? codeHeight(Math.min(codeRows, 6), panelCodeSize) + 8 : 0) +
    (anyText ? textBlock(15, captionLines) : 0);
  const figureHeight = anyFigure ? Math.max(120, bottom - top - captionBlock) : 0;
  const firstContent = b.elements.length;
  let lowest = top;
  s.panels.forEach((p, i) => {
    const col = cols[i];
    const name = `panel ${i + 1}`;
    let y = top + cardPad;
    if (p.figure) {
      b.figure(
        p.figure,
        { left: col.left, top: y, width: col.width, height: figureHeight },
        `${name} figure`,
      );
      y += figureHeight + 6;
    } else if (anyFigure) {
      y += figureHeight + 6;
    }
    const inner = { left: col.left + cardPad - 10, width: col.width - 2 * cardPad + 20 };
    const iconRoom = b.icon(
      p.icon,
      { left: inner.left + 10, top: y + 10 + (headingSize * 1.5 - 24) / 2 },
      24,
      `${name} icon`,
    );
    y =
      b.text(
        `panel ${i + 1} heading`,
        p.heading,
        { left: inner.left + iconRoom, width: inner.width - iconRoom, top: y },
        {
          fontSize: headingSize,
          color: b.theme.title,
          bold: true,
          maxLines: anyFigure ? 1 : 2,
          name: `${name} heading`,
          textType: 'itemTitle',
        },
      ) - 6;
    if (p.formula) {
      y =
        b.formula(
          p.formula,
          { left: col.left + cardPad, top: y + 2, width: col.width - 2 * cardPad, height: 30 },
          b.theme.title,
          `${name} formula`,
        ) + 4;
    }
    if (p.code) {
      y =
        b.code(
          `panel ${i + 1} code`,
          p.code,
          s.language ?? '',
          { left: col.left + cardPad, top: y + 4, width: col.width - 2 * cardPad },
          { fontSize: panelCodeSize, maxLines: 6, name: `${name} code` },
        ) + 6;
    }
    if (p.text) {
      const room = Math.floor((bottom - cardPad - y - 22) / (15 * 1.5));
      y = b.text(
        `panel ${i + 1} text`,
        p.text,
        { ...inner, top: y },
        {
          fontSize: 15,
          color: b.theme.text,
          maxLines: Math.max(1, Math.min(anyFigure ? captionLines : 8, room)),
          name: `${name} text`,
          textType: 'content',
        },
      );
    }
    lowest = Math.max(lowest, y);
  });
  if (!anyFigure) {
    // Cards as tall as the tallest panel, behind the text.
    const height = lowest - top + cardPad - 6;
    const cards = cols.map((col, i) =>
      panel(
        { left: col.left, top, width: col.width, height },
        b.theme.panel,
        `panel ${i + 1}`,
        b.theme.panelBorder,
      ),
    );
    b.elements.splice(firstContent, 0, ...cards);
    return top + height;
  }
  return lowest;
}

const textBlock = (fontSize: number, lines: number) => 22 + lines * fontSize * 1.5;

/** A column of points (heading, formula, sentence), each a fixed share of the height. */
function pointColumn(
  b: Builder,
  points: Point[],
  col: { left: number; width: number },
  top: number,
  bottom: number,
  label: string,
  offset = 0,
  language = '',
) {
  const share = (bottom - top) / points.length;
  let lowest = top;
  points.forEach((p, n) => {
    const i = n + offset;
    const shareTop = top + n * share;
    let y = shareTop;
    const limit = y + share - 8;
    if (p.heading) {
      const iconRoom = b.icon(
        p.icon,
        { left: col.left, top: y + 10 + (19 * 1.5 - 24) / 2 },
        24,
        `${label} ${i + 1} icon`,
      );
      y =
        b.text(
          `${label} ${i + 1} heading`,
          p.heading,
          { left: col.left - 10 + iconRoom, top: y, width: col.width + 20 - iconRoom },
          {
            fontSize: 19,
            color: b.theme.title,
            bold: true,
            maxLines: 1,
            name: `${label} ${i + 1} heading`,
            textType: 'itemTitle',
          },
        ) - 8;
    }
    if (p.formula) {
      y =
        b.formula(
          p.formula,
          { left: col.left, top: y + 2, width: col.width, height: 30 },
          b.theme.title,
          `${label} ${i + 1} formula`,
        ) + 4;
    }
    if (p.code) {
      // Leave room for at least one line of text under the snippet.
      const codeRoom = Math.max(
        1,
        Math.floor((limit - y - 4 - 50 - textBlock(16, 1)) / (14 * 1.6)),
      );
      y =
        b.code(
          `${label} ${i + 1} code`,
          p.code,
          language,
          { left: col.left, top: y + 4, width: col.width },
          { fontSize: 14, maxLines: Math.min(6, codeRoom), name: `${label} ${i + 1} code` },
        ) + 4;
    }
    const room = Math.max(1, Math.floor((limit - y - 22) / (16 * 1.5)));
    lowest = b.text(
      `${label} ${i + 1} text`,
      p.text,
      { left: col.left - 10, top: y, width: col.width + 20 },
      {
        fontSize: 16,
        color: b.theme.text,
        maxLines: room,
        name: `${label} ${i + 1} text`,
        textType: 'content',
      },
    );
  });
  return lowest;
}

function compileFigureFocus(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'figure-focus' }>,
  top: number,
  bottom: number,
) {
  const [left, right] = columns(2, PAD, CANVAS.width - PAD, 40).map((c, i) =>
    i === 0
      ? { left: c.left, width: c.width * 1.25 }
      : { left: c.left + c.width * 0.25, width: c.width * 0.75 },
  );
  b.figure(s.figure, { left: left.left, top, width: left.width, height: bottom - top }, 'figure');
  pointColumn(b, s.points, right, top, bottom, 'point', 0, s.language);
  return bottom;
}

/**
 * A program on the left, in a code window big enough to read from the back of
 * a room, and 1 to 3 points on the right that say what its parts do. The
 * window is as tall as the code needs, never taller.
 */
function compileCodeFocus(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'code-focus' }>,
  top: number,
  bottom: number,
) {
  const [left, right] = columns(2, PAD, CANVAS.width - PAD, 36).map((c, i) =>
    i === 0
      ? { left: c.left, width: c.width * 1.06 }
      : { left: c.left + c.width * 0.06, width: c.width * 0.94 },
  );
  const lines = codeLines(s.code).length;
  const fontSize = lines <= 8 ? 16 : lines <= 11 ? 15 : 14;
  const maxLines = Math.max(1, Math.floor((bottom - top - 50) / (fontSize * 1.6)));
  const codeBottom = b.code(
    'the code',
    s.code,
    s.language ?? '',
    { left: left.left, top, width: left.width },
    { fontSize, maxLines, name: 'code', lineNumbers: lines > 3 },
  );
  const pointsBottom = pointColumn(
    b,
    s.points,
    right,
    top + 4,
    // Points share the body's height, so each has room for a heading and two lines.
    Math.max(codeBottom, bottom - (s.points.length < 3 ? 60 : 0)),
    'point',
    0,
    s.language,
  );
  return Math.max(codeBottom, pointsBottom);
}

function compileSteps(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'steps' }>,
  top: number,
  bottom: number,
) {
  const area = s.figure
    ? { left: PAD, width: (CANVAS.width - 2 * PAD) * 0.55 }
    : { left: PAD, width: CANVAS.width - 2 * PAD };
  if (s.figure) {
    const fx = area.left + area.width + 40;
    b.figure(
      s.figure,
      { left: fx, top, width: CANVAS.width - PAD - fx, height: bottom - top },
      'figure',
    );
  }
  const share = (bottom - top) / s.steps.length;
  s.steps.forEach((step, i) => {
    const y = top + i * share;
    b.text(
      `step ${i + 1} number`,
      String(i + 1),
      { left: area.left - 10, top: y - 4, width: 44 },
      {
        fontSize: 22,
        color: b.theme.accent,
        bold: true,
        maxLines: 1,
        name: `step ${i + 1}`,
      },
    );
    const inner = { left: area.left + 30, width: area.width - 30 };
    let ty = y;
    const stepCodeLines = step.code ? codeLines(step.code).length : 0;
    const formulaHeight = step.code
      ? Math.min(codeHeight(Math.min(stepCodeLines, 4), 13), share - 40)
      : step.formula
        ? Math.min(34, share * 0.45)
        : 0;
    const room = Math.max(1, Math.floor((share - formulaHeight - 24) / (16 * 1.5)));
    ty =
      b.text(
        `step ${i + 1} text`,
        step.text,
        { ...inner, top: ty },
        {
          fontSize: 16,
          color: b.theme.text,
          maxLines: Math.min(2, room),
          name: `step ${i + 1}`,
          textType: 'content',
        },
      ) - 8;
    if (step.code) {
      b.code(
        `step ${i + 1} code`,
        step.code,
        s.language ?? '',
        { left: inner.left + 10, top: ty + 2, width: inner.width - 10 },
        {
          fontSize: 13,
          maxLines: Math.max(1, Math.floor((formulaHeight - 50) / (13 * 1.6))),
          name: `step ${i + 1}`,
        },
      );
    } else if (step.formula) {
      b.formula(
        step.formula,
        { left: inner.left + 10, top: ty, width: inner.width - 10, height: formulaHeight },
        b.theme.title,
        `step ${i + 1}`,
      );
    }
  });
  return bottom;
}

function compileKeyPoints(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'key-points' }>,
  top: number,
  bottom: number,
) {
  const n = s.points.length;
  const perRow = n === 4 ? 2 : n;
  const rows = Math.ceil(n / perRow);
  const maxRowHeight = (bottom - top - GAP * (rows - 1)) / rows;
  const cols = columns(perRow);
  let y = top;
  for (let row = 0; row < rows; row += 1) {
    const first = b.elements.length;
    let lowest = y;
    for (let c = 0; c < perRow; c += 1) {
      const i = row * perRow + c;
      const p = s.points[i];
      if (!p) break;
      const col = cols[c];
      lowest = Math.max(
        lowest,
        pointColumn(
          b,
          [p],
          { left: col.left + 20, width: col.width - 40 },
          y + 16,
          y + maxRowHeight - 10,
          'point',
          i,
          s.language,
        ),
      );
    }
    // Room under the text for a wider font than measured, and cards tall
    // enough that one row doesn't leave the lower half of the slide empty.
    const height = Math.min(maxRowHeight, Math.max(lowest - y + 30, rows === 1 ? 200 : 0));
    const cards = cols
      .slice(0, Math.min(perRow, n - row * perRow))
      .map((col, c) =>
        panel(
          { left: col.left, top: y, width: col.width, height },
          b.theme.panel,
          `point ${row * perRow + c + 1}`,
          b.theme.panelBorder,
        ),
      );
    b.elements.splice(first, 0, ...cards);
    y += height + GAP;
  }
  return y - GAP;
}

function compileDefinition(
  b: Builder,
  s: Extract<LayoutSpec, { layout: 'definition' }>,
  top: number,
  bottom: number,
) {
  const area = s.figure
    ? { left: PAD, width: (CANVAS.width - 2 * PAD) * 0.52 }
    : { left: PAD, width: CANVAS.width - 2 * PAD };
  if (s.figure) {
    const fx = area.left + area.width + 40;
    b.figure(
      s.figure,
      { left: fx, top, width: CANVAS.width - PAD - fx, height: bottom - top },
      'figure',
    );
  }
  let y =
    b.text(
      'the term',
      s.term,
      { left: area.left - 10, top, width: area.width + 20 },
      {
        fontSize: 24,
        color: b.theme.accent,
        bold: true,
        maxLines: 1,
        name: 'term',
        textType: 'itemTitle',
      },
    ) - 6;
  y =
    b.text(
      'the definition',
      s.definition,
      { left: area.left - 10, top: y, width: area.width + 20 },
      {
        fontSize: 19,
        color: b.theme.title,
        maxLines: 4,
        name: 'definition',
        textType: 'content',
      },
    ) + 6;
  if (s.formula) {
    y =
      b.formula(
        s.formula,
        { left: area.left, top: y, width: area.width, height: 48 },
        b.theme.title,
        'formula',
      ) + 14;
  }
  if (s.code) {
    const room = Math.max(1, Math.floor((bottom - y - 50 - (s.example ? 50 : 0)) / (14 * 1.6)));
    y =
      b.code(
        'the code',
        s.code,
        s.language ?? '',
        { left: area.left, top: y, width: area.width },
        { fontSize: 14, maxLines: Math.min(8, room), name: 'code' },
      ) + 12;
  }
  if (s.example) {
    const room = Math.max(1, Math.floor((bottom - y - 22) / (16 * 1.5)));
    y = b.text(
      'the example',
      `Example: ${s.example}`,
      { left: area.left - 10, top: y, width: area.width + 20 },
      {
        fontSize: 16,
        color: b.theme.text,
        maxLines: Math.min(4, room),
        name: 'example',
        textType: 'content',
      },
    );
  }
  return s.figure ? bottom : y;
}

/** Lay out a spec. Call layoutProblems first; this assumes the shape is right. */
export function compileLayout(spec: LayoutSpec, theme: SlideTheme): CompiledSlide {
  PAD = theme.pad;
  GAP = theme.gap;
  const b = new Builder(theme);
  const top = header(b, spec);
  const bottom = bodyBottom(spec);
  const contentBottom =
    spec.layout === 'comparison'
      ? compileComparison(b, spec, top, bottom)
      : spec.layout === 'figure-focus'
        ? compileFigureFocus(b, spec, top, bottom)
        : spec.layout === 'steps'
          ? compileSteps(b, spec, top, bottom)
          : spec.layout === 'key-points'
            ? compileKeyPoints(b, spec, top, bottom)
            : spec.layout === 'code-focus'
              ? compileCodeFocus(b, spec, top, bottom)
              : compileDefinition(b, spec, top, bottom);
  takeaway(b, spec, contentBottom);
  for (const el of b.elements) {
    const right = el.left + ('width' in el && el.type !== 'line' ? el.width : 0);
    const lower = el.top + ('height' in el ? el.height : 0);
    if (right > CANVAS.width + 1 || lower > CANVAS.height + 1) {
      b.problems.push(`${el.name ?? el.type} runs off the slide: shorten the text above it`);
      break;
    }
  }
  return {
    elements: b.elements,
    background: { type: 'solid', color: theme.background },
    problems: b.problems,
  };
}
