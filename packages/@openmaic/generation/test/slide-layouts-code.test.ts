import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkLayoutSpec,
  SLIDE_ICON_NAMES,
  SLIDE_TEMPLATE_NAMES,
  SLIDE_THEMES,
  type LayoutSpec,
} from '@openmaic/generation';

const theme = SLIDE_THEMES.dark;

describe('code on layout slides', () => {
  it('lays out a program beside what its parts do', () => {
    const spec: LayoutSpec = {
      layout: 'code-focus',
      language: 'python',
      title: 'An if statement takes one of two paths',
      subtitle: 'Read the condition first, then follow the one branch that runs.',
      code: 'score = 75\nif score >= 60:\n    print("Pass")\nelse:\n    print("Try again")',
      points: [
        { heading: 'The condition', text: '`score >= 60` is either True or False.' },
        { heading: 'Only one branch runs', text: 'With 75 the program prints `Pass`.' },
      ],
      takeaway: 'An if picks exactly one path.',
    };
    const { problems, compiled } = checkLayoutSpec(spec, theme);
    expect(problems).toEqual([]);
    const code = compiled!.elements.find((el) => el.type === 'code');
    expect(code).toMatchObject({ type: 'code', language: 'python', name: 'code' });
    expect(code && 'lines' in code ? code.lines.map((l) => l.content) : []).toEqual([
      'score = 75',
      'if score >= 60:',
      '    print("Pass")',
      'else:',
      '    print("Try again")',
    ]);
    // Code in a sentence is set in a monospace font, without its backticks.
    const point = compiled!.elements.find((el) => el.name === 'point 1 text');
    expect(point && 'content' in point ? point.content : '').toContain('font-family:ui-monospace');
    expect(point && 'content' in point ? point.content : '').not.toContain('`');
  });

  it('puts snippets in panels as code windows', () => {
    const spec: LayoutSpec = {
      layout: 'comparison',
      language: 'python',
      title: 'Operators calculate or decide',
      panels: [
        { heading: 'Arithmetic gives a number', code: 'print(3 + 4 * 2)', text: 'Prints 11.' },
        { heading: 'Comparison gives True or False', code: 'print(5 > 3)', text: 'Prints True.' },
      ],
    };
    const { problems, compiled } = checkLayoutSpec(spec, theme);
    expect(problems).toEqual([]);
    expect(compiled!.elements.filter((el) => el.type === 'code')).toHaveLength(2);
  });

  it('refuses code written as a formula', () => {
    const spec: LayoutSpec = {
      layout: 'key-points',
      title: 'Logical operators join yes-or-no answers',
      points: [
        { heading: 'and', formula: '\\text{True and False} = False', text: 'Both must be true.' },
        { heading: 'compare', formula: 'x == 3', text: 'Checks a match.' },
      ],
    };
    const { problems } = checkLayoutSpec(spec, theme);
    expect(problems.some((p) => /point 1 formula is code, not math/.test(p))).toBe(true);
    expect(problems.some((p) => /point 2 formula is code, not math/.test(p))).toBe(true);
  });

  it('keeps real math as formulas, primes included', () => {
    const spec: LayoutSpec = {
      layout: 'key-points',
      title: 'The derivative is a slope',
      points: [
        { heading: 'Power rule', formula: "f'(x) = n x^{n-1}", text: 'Bring the power down.' },
        { heading: 'Limits', formula: '\\lim_{x \\to 1} \\frac{x^2-1}{x-1} = 2', text: 'A hole.' },
      ],
    };
    expect(checkLayoutSpec(spec, theme).problems).toEqual([]);
  });

  it('asks to cut code that does not fit', () => {
    const long = Array.from({ length: 20 }, (_, i) => `x${i} = ${i}`).join('\n');
    const spec: LayoutSpec = {
      layout: 'code-focus',
      language: 'python',
      title: 'Too much code',
      code: long,
      points: [{ text: 'Many lines.' }],
    };
    const { problems } = checkLayoutSpec(spec, theme);
    expect(problems.some((p) => /the code has 20 lines but has room for \d+/.test(p))).toBe(true);
  });
});

describe('slide templates and icons', () => {
  const spec: LayoutSpec = {
    layout: 'key-points',
    title: 'Three kinds of operators',
    points: [
      { heading: 'Arithmetic', icon: 'calculator', text: 'Gives a number.' },
      { heading: 'Comparison', icon: 'scale', text: 'Gives True or False.' },
      { heading: 'Logic', icon: 'git-branch', text: 'Joins True and False.' },
    ],
  };

  it('draws an icon before each heading', () => {
    const { problems, compiled } = checkLayoutSpec(spec, theme);
    expect(problems).toEqual([]);
    const icons = compiled!.elements.filter((el) => el.name?.endsWith(' icon'));
    expect(icons).toHaveLength(3);
    expect(icons[0]).toMatchObject({ type: 'shape', viewBox: [24, 24], fill: '' });
  });

  it('names an unknown icon as a problem', () => {
    const bad = { ...spec, points: [{ ...spec.points[0], icon: 'unicorn' }, spec.points[1]] };
    expect(checkLayoutSpec(bad, theme).problems.join(' ')).toMatch(/icon "unicorn" is not in/);
  });

  it('lays out every template, with its fonts, spacing and card style', () => {
    for (const name of SLIDE_TEMPLATE_NAMES) {
      const t = SLIDE_THEMES[name];
      const { problems, compiled } = checkLayoutSpec(spec, t);
      expect(problems, name).toEqual([]);
      expect(compiled!.background).toEqual({ type: 'solid', color: t.background });
      const title = compiled!.elements.find((el) => el.name === 'title');
      expect(title && 'defaultFontName' in title ? title.defaultFontName : '').toBe(
        t.titleFont ?? t.font,
      );
      expect(title?.left).toBe(t.pad - 10);
      const card = compiled!.elements.find((el) => el.name === 'point 1');
      expect(card && 'outline' in card ? card.outline?.color : undefined).toBe(t.panelBorder);
    }
  });

  it('lists every icon in the layout prompt', () => {
    const prompt = readFileSync(
      fileURLToPath(new URL('../templates/slide-layout/system.md', import.meta.url)),
      'utf8',
    );
    for (const name of SLIDE_ICON_NAMES) expect(prompt).toContain(`\`${name}\``);
  });
});
