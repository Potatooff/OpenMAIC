/**
 * Slide templates for the ready-made layouts. A template fixes everything a
 * slide's look depends on, so the model only writes words: the color palette,
 * the fonts, the spacing and how cards are drawn. Like a notes template, it
 * gives every slide in a course the same calm base whichever model writes it.
 *
 * Two meaning colors, `left` and `right`, carry the comparison on a slide
 * (from the left / from the right, before / after, option A / option B);
 * `accent` marks the one thing to look at. Nothing else on a slide is colored.
 */
export const SLIDE_TEMPLATE_NAMES = ['dark', 'light', 'notion', 'warm'] as const;
export type SlideTemplateName = (typeof SLIDE_TEMPLATE_NAMES)[number];

export interface SlideTheme {
  name: SlideTemplateName;
  /** A short label for settings and docs. */
  label: string;
  background: string;
  title: string;
  text: string;
  muted: string;
  axis: string;
  panel: string;
  /** Cards get a thin border in this color; filled only when left out. */
  panelBorder?: string;
  left: string;
  right: string;
  accent: string;
  /** Code inside a sentence: set apart by its font, in a quiet warm tone. */
  code: string;
  /** Icons beside headings. */
  icon: string;
  /** Body font, as a CSS font-family list; empty for the renderer's default. */
  font: string;
  /** Title font; the body font when left out. */
  titleFont?: string;
  titleSize: number;
  /** Margin around the slide and the gap between columns, in slide px. */
  pad: number;
  gap: number;
}

const INTER = 'Inter Variable, Inter, system-ui, sans-serif';
const LORA = 'Lora Variable, Lora, Georgia, serif';

export const SLIDE_THEMES: Record<SlideTemplateName, SlideTheme> = {
  dark: {
    name: 'dark',
    label: 'Studio (dark)',
    background: '#1f2433',
    title: '#e8ecf4',
    text: '#b9c0cf',
    muted: '#8a93a6',
    axis: '#5c6478',
    panel: '#283044',
    left: '#3ee0a6',
    right: '#ff9466',
    accent: '#7cb4ff',
    code: '#e6c98f',
    icon: '#7cb4ff',
    font: '',
    titleSize: 32,
    pad: 56,
    gap: 24,
  },
  light: {
    name: 'light',
    label: 'Paper (light)',
    background: '#f4f6f5',
    title: '#1d2430',
    text: '#4a5262',
    muted: '#6b7282',
    axis: '#8a93a6',
    panel: '#e6eaee',
    left: '#0f7a55',
    right: '#c2461b',
    accent: '#2f62c9',
    code: '#8a4b12',
    icon: '#2f62c9',
    font: '',
    titleSize: 32,
    pad: 56,
    gap: 24,
  },
  // Notion's own page look: white page, warm ink, hairline cards, roomy margins.
  notion: {
    name: 'notion',
    label: 'Notion (clean white)',
    background: '#ffffff',
    title: '#37352f',
    text: '#5f5e5b',
    muted: '#91918e',
    axis: '#c7c6c3',
    panel: '#fbfbfa',
    panelBorder: '#e9e9e7',
    left: '#0f7b6c',
    right: '#d9730d',
    accent: '#2383e2',
    code: '#c4554d',
    icon: '#37352f',
    font: INTER,
    titleSize: 30,
    pad: 64,
    gap: 20,
  },
  // A book page: cream paper, serif titles, soft cards.
  warm: {
    name: 'warm',
    label: 'Book (warm serif)',
    background: '#f7f3ea',
    title: '#2b2622',
    text: '#514840',
    muted: '#857a6e',
    axis: '#b7ab9b',
    panel: '#efe7d7',
    left: '#2f7d5b',
    right: '#b4532a',
    accent: '#2b6cb0',
    code: '#9a3b2b',
    icon: '#b4532a',
    font: INTER,
    titleFont: LORA,
    titleSize: 32,
    pad: 60,
    gap: 22,
  },
};

export function isSlideTemplateName(name: unknown): name is SlideTemplateName {
  return typeof name === 'string' && (SLIDE_TEMPLATE_NAMES as readonly string[]).includes(name);
}

/** The template by name; the dark studio template for anything else. */
export function slideTheme(name: unknown): SlideTheme {
  return isSlideTemplateName(name) ? SLIDE_THEMES[name] : SLIDE_THEMES.dark;
}
