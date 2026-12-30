import { describe, expect, it } from 'vitest';
import {
  applySlideTemplate,
  compileLayout,
  contrastRatio,
  courseSlideTemplate,
  generateSceneContent,
  SLIDE_THEMES,
  type GeneratedSlideContent,
  type SceneOutline,
} from '@openmaic/generation';

const outline: SceneOutline = {
  id: 's1',
  type: 'slide',
  title: 'Variables hold values',
  description: 'A variable is a name for a value.',
  keyPoints: ['x = 5 stores 5 under the name x'],
  order: 1,
};

/** What a model writes for a free-form slide when it picks its own colors. */
const FREE_FORM = JSON.stringify({
  background: { type: 'solid', color: '#ffffff' },
  elements: [
    {
      id: 'card',
      type: 'shape',
      left: 60,
      top: 140,
      width: 400,
      height: 200,
      path: 'M 0 0 L 1 0 L 1 1 L 0 1 Z',
      viewBox: [1, 1],
      fill: '#e8f4fd',
      fixedRatio: false,
    },
    {
      id: 'title',
      type: 'text',
      left: 60,
      top: 40,
      width: 880,
      height: 70,
      content: '<p style="font-size: 32px; color: #222222;">Variables hold values</p>',
      defaultFontName: '',
      defaultColor: '#333333',
    },
    {
      id: 'on-card',
      type: 'text',
      left: 80,
      top: 180,
      width: 360,
      height: 80,
      content: '<p style="font-size: 18px;">x = 5</p>',
      defaultFontName: '',
      defaultColor: '#333333',
    },
  ],
});

/** Ids can be rewritten after generation, so elements are found by what they hold. */
const MARKS: Record<string, (el: Record<string, unknown>) => boolean> = {
  title: (el) => el.type === 'text' && String(el.content).includes('Variables hold values'),
  'on-card': (el) => el.type === 'text' && String(el.content).includes('x = 5'),
  card: (el) => el.type === 'shape',
};
const find = (content: GeneratedSlideContent, mark: string) =>
  content.elements.find((el) => MARKS[mark]!(el as unknown as Record<string, unknown>));
const textOf = (content: GeneratedSlideContent, mark: string) =>
  find(content, mark) as unknown as { defaultColor: string; content: string };

describe('the picked slide template reaches every slide', () => {
  it('puts a free-form slide in the template when its layout fails twice', async () => {
    const prompts: string[] = [];
    const aiCall = async (system: string, user: string) => {
      prompts.push(user);
      // Two layout tries that aren't JSON, then the free-form slide.
      return /Slide Content Generator/.test(system) ? FREE_FORM : 'not json';
    };
    const content = (await generateSceneContent(outline, aiCall, {
      slideLayouts: true,
      slideTheme: 'dark',
    })) as GeneratedSlideContent;
    const dark = SLIDE_THEMES.dark;
    expect(content.background).toEqual({ type: 'solid', color: dark.background });
    // The free-form prompt was told the template's colors.
    expect(prompts.at(-1)).toContain(`page background ${dark.background}`);
    // Dark text on the dark page became readable, and so did its inline color.
    const title = textOf(content, 'title');
    expect(contrastRatio(title.defaultColor, dark.background)).toBeGreaterThanOrEqual(4.5);
    expect(title.content).not.toContain('#222222');
    // The pale card became the template's card, and its text reads on it.
    const card = find(content, 'card') as unknown as { fill: string };
    expect(card.fill).toBe(dark.panel);
    expect(
      contrastRatio(textOf(content, 'on-card').defaultColor, dark.panel),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('puts a slide with a picture in the template too', async () => {
    const aiCall = async () => FREE_FORM;
    const content = (await generateSceneContent(outline, aiCall, {
      slideLayouts: true,
      slideTheme: 'warm',
      assignedImages: [{ id: 'img_1', src: '', pageNumber: 1, description: 'a diagram' }],
      imageMapping: { img_1: 'https://example.com/a.png' },
    })) as GeneratedSlideContent;
    expect(content.background).toEqual({ type: 'solid', color: SLIDE_THEMES.warm.background });
  });

  it('leaves free-form slides alone where slides are not made from templates', async () => {
    const content = (await generateSceneContent(outline, async () => FREE_FORM, {
      slideLayouts: false,
      slideTheme: 'dark',
    })) as GeneratedSlideContent;
    expect(content.background).toEqual({ type: 'solid', color: '#ffffff' });
  });

  it('keeps colors that already read well', () => {
    const notion = SLIDE_THEMES.notion;
    const slide = applySlideTemplate(JSON.parse(FREE_FORM) as GeneratedSlideContent, 'notion');
    expect(textOf(slide, 'title').defaultColor).toBe('#333333');
    expect(slide.background).toEqual({ type: 'solid', color: notion.background });
    // Inter, the Notion template's font, where the model left the font empty.
    expect((find(slide, 'title') as unknown as { defaultFontName: string }).defaultFontName).toBe(
      notion.font,
    );
  });

  it('reads the course template from its layout slides, never from a plain white slide', () => {
    const layout = compileLayout(
      {
        layout: 'key-points',
        title: 'Hi',
        points: [
          { heading: 'A', text: 'B' },
          { heading: 'C', text: 'D' },
        ],
      },
      SLIDE_THEMES.warm,
    );
    const white = JSON.parse(FREE_FORM) as GeneratedSlideContent;
    expect(courseSlideTemplate([white])).toBeNull();
    expect(
      courseSlideTemplate([white, { background: layout.background, elements: layout.elements }]),
    ).toBe('warm');
  });
});
