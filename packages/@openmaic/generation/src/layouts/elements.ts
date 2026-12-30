/**
 * Builders for the slide elements a layout is made of. Every element is an
 * ordinary, editable OpenMAIC element (text, latex, shape, line), so a slide
 * made from a layout can be edited, exported to PowerPoint and narrated like
 * any other.
 */
import type {
  PPTCodeElement,
  PPTElement,
  PPTLatexElement,
  PPTLineElement,
  PPTShapeElement,
  PPTTextElement,
} from '@openmaic/dsl';
import { nanoid } from 'nanoid';
import type { SlideTheme } from './theme.js';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** The text height OpenMAIC's text box needs: 10px padding a side, line height 1.5. */
export function textHeight(fontSize: number, lines: number): number {
  return Math.round(22 + lines * fontSize * 1.5);
}

/** Rough width of a line of text, in px, at a font size. Wide letters count double. */
export function textWidth(text: string, fontSize: number, bold = false): number {
  let units = 0;
  for (const ch of text) {
    if (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) units += 1;
    else if (/[A-Z0-9MWmw@#%&]/.test(ch)) units += 0.64;
    else if (/[ il.,;:'|!]/.test(ch)) units += 0.3;
    else units += 0.53;
  }
  return units * fontSize * (bold ? 1.06 : 1);
}

/** How many lines `text` takes in a box `width` wide (inside the 10px padding). */
export function lineCount(text: string, fontSize: number, width: number, bold = false): number {
  const inner = Math.max(1, width - 20);
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    let line = '';
    let count = 1;
    for (const word of paragraph.split(/(\s+)/)) {
      const next = line + word;
      if (line.trim() && textWidth(next.trimEnd(), fontSize, bold) > inner) {
        count += 1;
        line = word.trimStart();
      } else {
        line = next;
      }
    }
    lines += count;
  }
  return lines;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Monospace stack for code inside slide text. */
export const MONO_FONT = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';

/** `code` in a slide text: shown in a monospace font. */
const INLINE_CODE_RE = /`([^`\n]+)`/g;

/** What a text reads as, without its color marks and code ticks: for measuring. */
export function plainText(content: string): string {
  return content.replace(/\{(?:left|right|accent):([^}]+)\}/g, '$1').replace(INLINE_CODE_RE, '$1');
}

export interface TextOptions {
  fontSize: number;
  color: string;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  /** Lines the box is sized for; counted from the text when left out. */
  lines?: number;
  name?: string;
  textType?: PPTTextElement['textType'];
  /** A font-family list for this text; the theme's body font when left out. */
  font?: string;
}

/**
 * A text element. `{left:word}`, `{right:word}` and `{accent:word}` in the
 * text color those words with the theme's meaning colors.
 */
export function text(
  content: string,
  at: { left: number; top: number; width: number },
  options: TextOptions,
  theme: SlideTheme,
): PPTTextElement {
  const plain = plainText(content);
  const lines = options.lines ?? lineCount(plain, options.fontSize, at.width, options.bold);
  const style = [
    `font-size:${options.fontSize}px`,
    `color:${options.color}`,
    options.align ? `text-align:${options.align}` : '',
  ]
    .filter(Boolean)
    .join(';');
  const paragraphs = content.split('\n').map((line) => {
    const html = escapeHtml(line)
      .replace(
        /\{(left|right|accent):([^}]+)\}/g,
        (_m, key: 'left' | 'right' | 'accent', word: string) =>
          `<span style="color:${theme[key]};"><strong>${word}</strong></span>`,
      )
      .replace(
        INLINE_CODE_RE,
        (_m, code: string) =>
          `<span style="font-family:${MONO_FONT};color:${theme.code};">${code}</span>`,
      );
    return `<p style="${style};">${options.bold ? `<strong>${html}</strong>` : html}</p>`;
  });
  return {
    id: `text_${nanoid(8)}`,
    type: 'text',
    left: round(at.left),
    top: round(at.top),
    width: round(at.width),
    height: textHeight(options.fontSize, lines),
    rotate: 0,
    content: paragraphs.join(''),
    defaultFontName: options.font ?? theme.font,
    defaultColor: options.color,
    lineHeight: 1.5,
    ...(options.textType ? { textType: options.textType } : {}),
    ...(options.name ? { name: options.name } : {}),
  };
}

export function latex(
  source: string,
  box: Box,
  color: string,
  align: PPTLatexElement['align'] = 'left',
  name?: string,
): PPTLatexElement {
  return {
    id: `latex_${nanoid(8)}`,
    type: 'latex',
    left: round(box.left),
    top: round(box.top),
    width: round(box.width),
    height: round(box.height),
    rotate: 0,
    latex: source,
    color,
    align,
    fixedRatio: true,
    ...(name ? { name } : {}),
  };
}

/** The code window's chrome: a 32px title bar and 8px padding above and below. */
const CODE_CHROME = 32 + 16 + 2;

/** Height of a code window showing `lines` lines at `fontSize` (line height 1.6). */
export function codeHeight(lines: number, fontSize: number): number {
  return Math.ceil(CODE_CHROME + lines * fontSize * 1.6);
}

/** Characters a code window `width` wide shows on one line, with line numbers. */
export function codeColumns(width: number, fontSize: number, lineNumbers = true): number {
  const gutter = lineNumbers ? 3.5 * fontSize + 24 : 0;
  return Math.floor((width - gutter - 16) / (fontSize * 0.6));
}

/** Code lines as the code window stores them: tabs as 4 spaces, no trailing blank lines. */
export function codeLines(source: string): string[] {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  while (lines.length > 1 && !lines[lines.length - 1].trim()) lines.pop();
  while (lines.length > 1 && !lines[0].trim()) lines.shift();
  return lines;
}

/** A code window, an ordinary editable code element with syntax highlighting. */
export function code(
  source: string,
  language: string,
  box: Box,
  options: { fontSize: number; lineNumbers?: boolean; name?: string },
): PPTCodeElement {
  return {
    id: `code_${nanoid(8)}`,
    type: 'code',
    left: round(box.left),
    top: round(box.top),
    width: round(box.width),
    height: round(box.height),
    rotate: 0,
    language: language || 'text',
    lines: codeLines(source).map((content) => ({ id: `line_${nanoid(6)}`, content })),
    showLineNumbers: options.lineNumbers ?? true,
    fontSize: options.fontSize,
    ...(options.name ? { name: options.name } : {}),
  };
}

export function line(
  from: [number, number],
  to: [number, number],
  options: {
    color: string;
    width?: number;
    dashed?: boolean;
    arrow?: boolean;
    name?: string;
  },
): PPTLineElement {
  const left = Math.min(from[0], to[0]);
  const top = Math.min(from[1], to[1]);
  return {
    id: `line_${nanoid(8)}`,
    type: 'line',
    left: round(left),
    top: round(top),
    width: options.width ?? 2,
    start: [round(from[0] - left), round(from[1] - top)],
    end: [round(to[0] - left), round(to[1] - top)],
    style: options.dashed ? 'dashed' : 'solid',
    color: options.color,
    points: ['', options.arrow ? 'arrow' : ''],
    ...(options.name ? { name: options.name } : {}),
  };
}

/** A stroked path, given in slide coordinates. */
export function curve(
  points: Array<[number, number]>,
  options: { color: string; width?: number; name?: string },
): PPTShapeElement | null {
  if (points.length < 2) return null;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - left);
  const height = Math.max(1, Math.max(...ys) - top);
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${round(p[0] - left, 2)} ${round(p[1] - top, 2)}`)
    .join(' ');
  return {
    id: `shape_${nanoid(8)}`,
    type: 'shape',
    left: round(left, 2),
    top: round(top, 2),
    width: round(width, 2),
    height: round(height, 2),
    rotate: 0,
    viewBox: [round(width, 2), round(height, 2)],
    path: d,
    fixedRatio: false,
    fill: '',
    outline: { style: 'solid', width: options.width ?? 3, color: options.color },
    ...(options.name ? { name: options.name } : {}),
  };
}

/** A dot: filled, or open (filled with the background) for a missing value. */
export function dot(
  center: [number, number],
  options: { color: string; open?: boolean; background: string; r?: number; name?: string },
): PPTShapeElement {
  const r = options.r ?? 6;
  const size = r * 2;
  return {
    id: `shape_${nanoid(8)}`,
    type: 'shape',
    left: round(center[0] - r),
    top: round(center[1] - r),
    width: size,
    height: size,
    rotate: 0,
    viewBox: [200, 200],
    path: 'M 100 0 A 100 100 0 1 1 100 200 A 100 100 0 1 1 100 0 Z',
    fixedRatio: true,
    fill: options.open ? options.background : options.color,
    outline: { style: 'solid', width: 2.5, color: options.color },
    ...(options.name ? { name: options.name } : {}),
  };
}

/** An icon from the vetted set, `size` px square, stroked in `color`. */
export function icon(
  path: string,
  at: { left: number; top: number },
  size: number,
  color: string,
  name?: string,
): PPTShapeElement {
  return {
    id: `shape_${nanoid(8)}`,
    type: 'shape',
    left: round(at.left),
    top: round(at.top),
    width: size,
    height: size,
    rotate: 0,
    viewBox: [24, 24],
    path,
    fixedRatio: true,
    fill: '',
    outline: { style: 'solid', width: 2, color },
    ...(name ? { name } : {}),
  };
}

/** A rounded panel behind a group of elements: filled, with a hairline border when given. */
export function panel(box: Box, fill: string, name?: string, border?: string): PPTShapeElement {
  const r = 24;
  const w = 1000;
  const h = round((1000 * box.height) / box.width);
  return {
    id: `shape_${nanoid(8)}`,
    type: 'shape',
    left: round(box.left),
    top: round(box.top),
    width: round(box.width),
    height: round(box.height),
    rotate: 0,
    viewBox: [w, h],
    path: `M ${r} 0 L ${w - r} 0 Q ${w} 0 ${w} ${r} L ${w} ${h - r} Q ${w} ${h} ${w - r} ${h} L ${r} ${h} Q 0 ${h} 0 ${h - r} L 0 ${r} Q 0 0 ${r} 0 Z`,
    fixedRatio: false,
    fill,
    ...(border ? { outline: { style: 'solid' as const, width: 1, color: border } } : {}),
    ...(name ? { name } : {}),
  };
}

export type LayoutElement = PPTElement;
