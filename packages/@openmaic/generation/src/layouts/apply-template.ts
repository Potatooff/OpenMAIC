/**
 * Puts a free-form slide in the course's template, so a course drawn in one
 * template doesn't get a slide in another.
 *
 * Most slides of a course with templates are made from ready-made layouts and
 * are drawn in the template already. A few aren't: a slide with a picture or
 * a video, a slide whose layout failed its checks twice, and a slide the
 * editor adds or changes. The model writes those from scratch with its own
 * colors (white page, dark grey text by default), which on a dark template
 * gives one white slide in a dark course, or dark text the learner can't read.
 *
 * This pass sets the template's page color and fonts, and fixes every color
 * that would be hard to read on what it sits on: text, formulas, lines, chart
 * labels, table text, and cards whose fill fights the page. A color that reads
 * fine is kept, so the model's accents survive.
 */
import type { GeneratedSlideContent } from '../scene-types.js';
import { SLIDE_THEMES, type SlideTemplateName, type SlideTheme } from './theme.js';

type Rgb = [number, number, number];

function parseColor(value: unknown): Rgb | null {
  if (typeof value !== 'string') return null;
  const text = value.trim().toLowerCase();
  let match = /^#([0-9a-f]{3})$/.exec(text);
  if (match) return [...match[1]!].map((c) => parseInt(c + c, 16)) as Rgb;
  match = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(text);
  if (match) {
    const hex = match[1]!;
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
  }
  match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(text);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
  if (text === 'white') return [255, 255, 255];
  if (text === 'black') return [0, 0, 0];
  return null;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio between two colors, or null when either can't be read. */
export function contrastRatio(a: unknown, b: unknown): number | null {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return null;
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text needs 4.5:1 against what it sits on; large shapes and lines 1.5:1 to show at all. */
const TEXT_CONTRAST = 4.5;
const LINE_CONTRAST = 1.5;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

const isDarkTheme = (theme: SlideTheme) => luminance(parseColor(theme.background)!) < 0.2;

/** A text color that reads on `backdrop`: the template's own when it does, else black or white. */
function readableOn(backdrop: string, theme: SlideTheme, preferred: string): string {
  if ((contrastRatio(preferred, backdrop) ?? 0) >= TEXT_CONTRAST) return preferred;
  if ((contrastRatio(theme.text, backdrop) ?? 0) >= TEXT_CONTRAST) return theme.text;
  return (contrastRatio('#111111', backdrop) ?? 0) >= (contrastRatio('#ffffff', backdrop) ?? 0)
    ? '#111111'
    : '#ffffff';
}

/** Recolors every `color:` in inline styles that doesn't read on the backdrop. */
function fixInlineColors(html: string, backdrop: string, fallback: string): string {
  return html.replace(
    /(^|[;"'\s])color\s*:\s*([^;"']+)/gi,
    (whole: string, lead: string, value: string) => {
      const ratio = contrastRatio(value.trim(), backdrop);
      return ratio !== null && ratio < TEXT_CONTRAST ? `${lead}color: ${fallback}` : whole;
    },
  );
}

/** Whether `inner`'s center lies inside `outer`. */
function centerInside(inner: Box, outer: Box): boolean {
  const x = inner.left + inner.width / 2;
  const y = inner.top + inner.height / 2;
  return (
    x >= outer.left &&
    x <= outer.left + outer.width &&
    y >= outer.top &&
    y <= outer.top + outer.height
  );
}

export function applySlideTemplate(
  content: GeneratedSlideContent,
  template: SlideTemplateName,
): GeneratedSlideContent {
  const theme = SLIDE_THEMES[template];
  if (!theme) return content;
  const dark = isDarkTheme(theme);
  const page = theme.background;
  const shapes: Array<{ box: Box; fill: string }> = [];
  const backdropOf = (box: Box): string => {
    // The last card drawn before this element, under its center.
    for (let i = shapes.length - 1; i >= 0; i -= 1) {
      if (centerInside(box, shapes[i]!.box)) return shapes[i]!.fill;
    }
    return page;
  };
  const elements = content.elements.map((source) => {
    const el = { ...source } as Record<string, unknown> & Box & { type: string };
    const box: Box = {
      left: Number(el.left) || 0,
      top: Number(el.top) || 0,
      width: Number(el.width) || 0,
      height: Number(el.height) || 0,
    };
    switch (el.type) {
      case 'shape': {
        const fill = typeof el.fill === 'string' ? el.fill : '';
        const rgb = parseColor(fill);
        // A card as light as a sheet of paper on a dark template, or as dark
        // as ink on a light one, becomes the template's card.
        if (rgb && !el.gradient && !el.pattern) {
          const lum = luminance(rgb);
          if ((dark && lum > 0.55) || (!dark && lum < 0.04)) el.fill = theme.panel;
        }
        const backdrop = typeof el.fill === 'string' && parseColor(el.fill) ? el.fill : page;
        const text = el.text as { content?: string; defaultColor?: string } | undefined;
        if (text && typeof text.content === 'string') {
          const color = readableOn(backdrop, theme, text.defaultColor || theme.text);
          el.text = {
            ...text,
            defaultColor: color,
            content: fixInlineColors(text.content, backdrop, color),
          };
        }
        if (box.width * box.height > 0) shapes.push({ box, fill: backdrop });
        break;
      }
      case 'text': {
        const backdrop =
          typeof el.fill === 'string' && parseColor(el.fill) ? el.fill : backdropOf(box);
        const color = readableOn(backdrop, theme, String(el.defaultColor || theme.text));
        el.defaultColor = color;
        if (typeof el.content === 'string') {
          el.content = fixInlineColors(el.content, backdrop, color);
        }
        if (theme.font && !el.defaultFontName) el.defaultFontName = theme.font;
        break;
      }
      case 'latex': {
        el.color = readableOn(backdropOf(box), theme, String(el.color || theme.text));
        break;
      }
      case 'line': {
        if ((contrastRatio(el.color, page) ?? 0) < LINE_CONTRAST) el.color = theme.muted;
        break;
      }
      case 'chart': {
        const backdrop = typeof el.fill === 'string' && parseColor(el.fill) ? el.fill : page;
        el.textColor = readableOn(backdrop, theme, String(el.textColor || theme.text));
        if ((contrastRatio(el.lineColor, backdrop) ?? LINE_CONTRAST) < LINE_CONTRAST) {
          el.lineColor = theme.axis;
        }
        break;
      }
      case 'table': {
        const rows = el.data as Array<Array<Record<string, unknown>>> | undefined;
        if (Array.isArray(rows)) {
          el.data = rows.map((row) =>
            Array.isArray(row)
              ? row.map((cell) => {
                  const style = (cell?.style ?? {}) as Record<string, unknown>;
                  const backdrop =
                    typeof style.backcolor === 'string' && parseColor(style.backcolor)
                      ? style.backcolor
                      : page;
                  return {
                    ...cell,
                    style: {
                      ...style,
                      color: readableOn(backdrop, theme, String(style.color || theme.text)),
                    },
                  };
                })
              : row,
          );
        }
        break;
      }
    }
    return el as unknown as (typeof content.elements)[number];
  });
  return { ...content, elements, background: { type: 'solid', color: page } };
}

/**
 * The template a course is drawn in, read from its slides: the first slide
 * made from a layout (it has an element named `title`) whose page color is a
 * template's. Null for a course with none (one made before templates, or
 * with layouts off), which keeps its slides as the model writes them. A
 * free-form white slide alone never counts, so an old white course isn't
 * mistaken for the Notion template.
 */
export function courseSlideTemplate(
  slides: ReadonlyArray<{ background?: unknown; elements?: ReadonlyArray<unknown> }>,
): SlideTemplateName | null {
  for (const slide of slides) {
    const color = (slide.background as { color?: unknown } | null | undefined)?.color;
    if (typeof color !== 'string') continue;
    const fromLayout = (slide.elements ?? []).some(
      (el) => (el as { name?: unknown } | null)?.name === 'title',
    );
    if (!fromLayout) continue;
    const found = (Object.keys(SLIDE_THEMES) as SlideTemplateName[]).find(
      (name) => SLIDE_THEMES[name].background.toLowerCase() === color.trim().toLowerCase(),
    );
    if (found) return found;
  }
  return null;
}
