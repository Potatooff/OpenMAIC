// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/hooks/use-i18n', () => ({
  useI18n: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? [key, ...Object.values(options)].join('|') : key,
    locale: 'en-US',
    setLocale: () => {},
  }),
}));

import { CourseBrief, type BriefChoices } from '@/components/home/course-brief';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const roots: Root[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

function mount(onStart: (choices: BriefChoices) => void, onSkip: (choices: BriefChoices) => void) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() =>
    root.render(
      createElement(CourseBrief, {
        questions: [
          { id: 'q1', question: 'Have you coded before?', options: ['Never', 'A little'] },
        ],
        slideTemplates: { names: ['dark', 'light', 'notion', 'warm'], default: 'dark' },
        onStart: (_answers, choices) => onStart(choices),
        onSkip,
      }),
    ),
  );
  return host;
}

const click = (element: Element | null) => {
  if (!element) throw new Error('element not found');
  act(() => (element as HTMLElement).click());
};

describe('the choices before a course', () => {
  it('sends the picked look and size when the course starts', () => {
    const started: BriefChoices[] = [];
    const host = mount(
      (c) => started.push(c),
      () => {},
    );
    click(host.querySelector('[data-template="notion"]'));
    click(host.querySelector('[data-size="short"]'));
    click(host.querySelector('[data-testid="course-brief-start"]'));
    expect(started).toEqual([{ slideTemplate: 'notion', courseSize: { preset: 'short' } }]);
  });

  it('keeps the picked look and size when the questions are skipped', () => {
    const skipped: BriefChoices[] = [];
    const host = mount(
      () => {},
      (c) => skipped.push(c),
    );
    click(host.querySelector('[data-template="warm"]'));
    click(host.querySelector('[data-testid="course-brief-skip"]'));
    expect(skipped).toEqual([{ slideTemplate: 'warm', courseSize: undefined }]);
  });

  it("sends the server's default look when nothing is picked", () => {
    const started: BriefChoices[] = [];
    const host = mount(
      (c) => started.push(c),
      () => {},
    );
    click(host.querySelector('[data-testid="course-brief-start"]'));
    expect(started).toEqual([{ slideTemplate: 'dark', courseSize: undefined }]);
  });
});
